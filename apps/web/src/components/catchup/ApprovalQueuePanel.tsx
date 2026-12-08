import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  fullAccessOverrideExplanation,
  PUSH_HOOKS_APPROVAL_QUESTION,
  sendApprovalFeedback,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProviderApprovalDecision,
  type RuntimeRequestId,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ArrowDownUpIcon,
  BotIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  MessageSquareReplyIcon,
  ServerIcon,
  ShieldCheckIcon,
  ShieldQuestionIcon,
} from "lucide-react";
import { useState } from "react";

import { ApprovalText } from "~/components/chat/ApprovalText";
import { ComposerPendingApprovalActions } from "~/components/chat/ComposerPendingApprovalActions";
import { PushHooksApprovalDetails } from "~/components/chat/PushHooksApprovalDetails";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";
import { environmentSummaries } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { useEnvironmentScope } from "~/state/session";
import { environmentThreadShells, threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  buildApprovalQueue,
  type ApprovalQueueEntry,
  type ApprovalQueueSort,
} from "./approvalQueue.logic";
import { allPendingApprovalsAtom } from "./approvalQueueAtoms";
import { formatRelativeTimeCompact } from "./catchUpQueue.logic";

function ApprovalQueueCard({
  entry,
  nowMs,
  showEnvironmentPill,
  onOpenThread,
  onOpenParent,
}: {
  entry: ApprovalQueueEntry;
  nowMs: number;
  showEnvironmentPill: boolean;
  onOpenThread: () => void;
  onOpenParent: (() => void) | null;
}) {
  const gt = useGT();
  const messages = useMessages();
  const canRespond = useEnvironmentScope(entry.thread.environmentId, AuthOrchestrationOperateScope);
  const respond = useAtomCommand(threadEnvironment.respondToApproval, { reportFailure: false });
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");

  const { approval } = entry;
  const waitLabel = formatRelativeTimeCompact(entry.createdAtMs, nowMs);

  const kindLabel = (() => {
    switch (approval.requestKind) {
      case "command":
        return gt`Command`;
      case "file-read":
        return gt`File read`;
      case "file-change":
        return gt`File change`;
      default:
        return gt`Approval`;
    }
  })();

  const handleDecision = async (
    requestId: RuntimeRequestId,
    decision: ProviderApprovalDecision,
    feedback?: string,
  ) => {
    if (!canRespond || responding) return undefined;
    setResponding(true);
    setError(null);
    const result = await respond({
      environmentId: entry.thread.environmentId,
      input: {
        threadId: entry.thread.id,
        requestId,
        decision,
        ...(feedback ? { feedback } : {}),
      },
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setError(
        failure instanceof Error ? failure.message : gt`Failed to submit approval decision.`,
      );
    }
    setResponding(false);
    return result;
  };

  const handleSubmitFeedback = async () => {
    if (!feedbackText.trim() || responding || !canRespond) return;
    const sent = await sendApprovalFeedback(approval, feedbackText, handleDecision);
    if (sent) {
      setFeedbackText("");
      setFeedbackOpen(false);
    }
  };

  return (
    <section
      data-slot="approval-queue-card"
      aria-label={gt`Approval from ${{ title: entry.thread.title }}`}
      className={cn(
        "rounded-xl border border-warning/35 bg-card/85 p-3.5 transition-colors hover:border-warning/55",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge size="sm" variant="warning">
            <ShieldQuestionIcon />
            {kindLabel}
          </Badge>
          {entry.isSubagent ? (
            <Badge size="sm" variant="secondary">
              <BotIcon />
              {gt`Subagent`}
            </Badge>
          ) : null}
          {showEnvironmentPill && entry.environmentName ? (
            <Badge size="sm" variant="outline">
              <ServerIcon />
              <span className="max-w-28 truncate">{entry.environmentName}</span>
            </Badge>
          ) : null}
          {entry.projectName ? (
            <span className="max-w-36 truncate text-xs text-muted-foreground">
              {entry.projectName}
            </span>
          ) : null}
          {entry.thread.branch ? (
            <span className="inline-flex max-w-32 items-center gap-1 truncate text-xs text-muted-foreground/80">
              <GitBranchIcon className="size-3 shrink-0" />
              <span className="truncate">{entry.thread.branch}</span>
            </span>
          ) : null}
        </div>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{waitLabel}</span>
      </div>

      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <button
          type="button"
          onClick={onOpenThread}
          className="cursor-pointer text-left text-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:underline"
        >
          <span className="line-clamp-1">{entry.thread.title || gt`Untitled thread`}</span>
        </button>
        {entry.parentTitle && onOpenParent ? (
          <button
            type="button"
            onClick={onOpenParent}
            className="cursor-pointer text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            {gt`in ${{ parent: entry.parentTitle }}`}
          </button>
        ) : null}
      </div>

      <div className="mt-2.5 max-h-48 overflow-y-auto rounded-lg border border-border/70 bg-background/80 p-2.5 text-xs">
        {approval.pushHooks ? (
          <>
            <p className="mb-1">{messages(PUSH_HOOKS_APPROVAL_QUESTION)}</p>
            <PushHooksApprovalDetails pushHooks={approval.pushHooks} />
          </>
        ) : (
          <ApprovalText text={approval.detail || approval.requestKind} />
        )}
      </div>

      {approval.appName ? (
        <p className="mt-2 text-xs text-muted-foreground">{approval.appName}</p>
      ) : null}
      {approval.reason ? (
        <p className="mt-1.5 text-xs text-muted-foreground">{approval.reason}</p>
      ) : null}
      {approval.fullAccessOverride ? (
        <p className="mt-1.5 text-xs text-muted-foreground">
          {fullAccessOverrideExplanation(approval.fullAccessOverride, messages)}
        </p>
      ) : null}
      {approval.responseCapability !== "live" ? (
        <p className="mt-2 text-xs text-warning">
          {gt`Provider process is gone. Open the thread to interrupt or restart it.`}
        </p>
      ) : null}

      {feedbackOpen && approval.supportsFeedback ? (
        <div className="mt-2.5 flex items-center gap-1.5">
          <Input
            size="sm"
            value={feedbackText}
            onChange={(event) => setFeedbackText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void handleSubmitFeedback();
              } else if (event.key === "Escape") {
                setFeedbackOpen(false);
              }
            }}
            placeholder={gt`Explain why you're declining or how to redirect...`}
            disabled={responding || !canRespond}
          />
          <Button
            size="xs"
            variant="destructive-outline"
            disabled={!feedbackText.trim() || responding || !canRespond}
            onClick={() => void handleSubmitFeedback()}
          >
            {gt`Send & decline`}
          </Button>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <ComposerPendingApprovalActions
            requestId={approval.requestId}
            isResponding={responding}
            canRespond={approval.responseCapability === "live"}
            disabled={!canRespond}
            options={approval.options}
            onRespondToApproval={handleDecision}
          />
        </div>

        <div className="flex items-center gap-1">
          {approval.supportsFeedback && approval.responseCapability === "live" ? (
            <Button
              size="xs"
              variant="ghost-muted"
              onClick={() => setFeedbackOpen((open) => !open)}
            >
              <MessageSquareReplyIcon />
              {gt`Feedback`}
            </Button>
          ) : null}
          <Button size="xs" variant="ghost-muted" onClick={onOpenThread}>
            <ExternalLinkIcon />
            {gt`Open`}
          </Button>
        </div>
      </div>

      {error !== null ? (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

export function ApprovalQueuePanel({
  environmentId,
  nowMs,
  onCloseSheet,
}: {
  environmentId: EnvironmentId | "all";
  nowMs: number;
  onCloseSheet: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [sort, setSort] = useState<ApprovalQueueSort>("oldest");

  const rawApprovals = useAtomValue(allPendingApprovalsAtom);
  const allThreads = useAtomValue(environmentThreadShells.threadShellsAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const environmentIdentities = useAtomValue(environmentSummaries.identitiesAtom);

  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const environmentNameById = new Map(
    environmentIdentities.map((identity) => [identity.environmentId, identity.label] as const),
  );

  const queue = buildApprovalQueue({
    rawApprovals,
    allThreads,
    environmentId,
    sort,
    resolveProjectName: (thread) =>
      projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.title ?? null,
    resolveEnvironmentName: (envId) => environmentNameById.get(envId) ?? null,
  });

  const navigateToThread = (envId: EnvironmentId, threadId: string) => {
    onCloseSheet();
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: envId, threadId },
    });
  };

  if (queue.entries.length === 0) {
    return (
      <Empty size="compact">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ShieldCheckIcon />
          </EmptyMedia>
          <EmptyTitle>{gt`No pending approvals`}</EmptyTitle>
          <EmptyDescription>
            {gt`All agents and delegated subagents across your connected machines are clear to run.`}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {gt`${{ count: queue.entries.length }} waiting · oldest first keeps blocked agents moving`}
        </span>
        <Button
          size="micro"
          variant="ghost-muted"
          onClick={() => setSort((current) => (current === "oldest" ? "newest" : "oldest"))}
        >
          <ArrowDownUpIcon />
          {sort === "oldest" ? gt`Oldest first` : gt`Newest first`}
        </Button>
      </div>

      {queue.entries.map((entry) => (
        <ApprovalQueueCard
          key={entry.id}
          entry={entry}
          nowMs={nowMs}
          showEnvironmentPill={environmentIdentities.length > 1}
          onOpenThread={() =>
            navigateToThread(entry.threadRef.environmentId, entry.threadRef.threadId)
          }
          onOpenParent={
            entry.parentThreadRef
              ? () =>
                  navigateToThread(
                    entry.parentThreadRef!.environmentId,
                    entry.parentThreadRef!.threadId,
                  )
              : null
          }
        />
      ))}
    </div>
  );
}
