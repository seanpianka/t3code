import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  FULL_ACCESS_OVERRIDE_QUESTION,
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
import { msg, part, plural, T, useGT, useMessages, type Msg } from "gt-react";
import {
  BotIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  MessageSquareReplyIcon,
  ServerIcon,
  ShieldCheckIcon,
  ShieldQuestionIcon,
} from "lucide-react";
import { useState } from "react";

import { RelativeTime } from "~/components/RelativeTime";
import { ApprovalText } from "~/components/chat/ApprovalText";
import { ComposerPendingApprovalActions } from "~/components/chat/ComposerPendingApprovalActions";
import { PushHooksApprovalDetails } from "~/components/chat/PushHooksApprovalDetails";
import { Button, InlineButton } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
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

const APPROVAL_DETAIL_LABELS: Record<
  ApprovalQueueEntry["approval"]["requestKind"],
  { readonly kindLabel: string | Msg; readonly detailLabel: string | Msg }
> = {
  command: {
    kindLabel: msg({ context: "noun, shell command awaiting approval" })`Command`,
    detailLabel: msg({ context: "noun, shell command awaiting approval" })`Command`,
  },
  "file-change": {
    kindLabel: msg("File change"),
    detailLabel: msg("File change"),
  },
  "file-read": {
    kindLabel: msg("File read"),
    detailLabel: msg("File to read"),
  },
  permission: {
    kindLabel: msg("Approval"),
    detailLabel: msg("Permission request"),
  },
  "mcp-elicitation": {
    kindLabel: msg("Approval"),
    detailLabel: msg("App access request"),
  },
};

function ApprovalQueueRow({
  entry,
  compact,
  showEnvironmentName,
  onOpenThread,
  onOpenParent,
}: {
  entry: ApprovalQueueEntry;
  compact: boolean;
  showEnvironmentName: boolean;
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
  const presentation = APPROVAL_DETAIL_LABELS[approval.requestKind];
  const createdAtIso = entry.createdAtMs > 0 ? new Date(entry.createdAtMs).toISOString() : null;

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
      data-slot="approval-queue-row"
      aria-label={gt`Approval from ${{ title: entry.thread.title }}`}
      className={cn(
        "border-l-2 border-l-warning transition-colors hover:bg-accent/25",
        compact ? "px-3 py-2.5" : "px-4 py-3.5",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <ShieldQuestionIcon
            aria-hidden
            className="mt-0.5 size-3.5 shrink-0 self-start text-warning-foreground"
          />
          <button
            type="button"
            onClick={onOpenThread}
            className="min-w-0 cursor-pointer truncate text-left text-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:underline"
          >
            {entry.thread.title || gt`Untitled thread`}
          </button>
          {entry.parentTitle && onOpenParent ? (
            <button
              type="button"
              onClick={onOpenParent}
              className="shrink-0 cursor-pointer text-2xs text-muted-foreground hover:text-foreground hover:underline"
            >
              {gt`in ${{ parent: entry.parentTitle }}`}
            </button>
          ) : null}
        </div>
        {createdAtIso ? (
          <span className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground tabular-nums">
            <RelativeTime timestamp={createdAtIso} />
          </span>
        ) : null}
      </div>

      <div className="mt-0.5 ms-5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
        <span className="font-medium text-warning-foreground">
          {messages(presentation.kindLabel)}
        </span>
        {entry.isSubagent ? (
          <span className="inline-flex items-center gap-1">
            <BotIcon aria-hidden className="size-3 shrink-0" />
            {gt`Subagent`}
          </span>
        ) : null}
        {entry.projectName ? <span className="max-w-36 truncate">{entry.projectName}</span> : null}
        {entry.thread.branch ? (
          <span className="inline-flex max-w-32 items-center gap-0.5 truncate">
            <GitBranchIcon aria-hidden className="size-2.5 shrink-0" />
            <span className="truncate">{entry.thread.branch}</span>
          </span>
        ) : null}
        {showEnvironmentName && entry.environmentName ? (
          <span className="inline-flex max-w-28 items-center gap-0.5 truncate">
            <ServerIcon aria-hidden className="size-2.5 shrink-0" />
            <span className="truncate">{entry.environmentName}</span>
          </span>
        ) : null}
      </div>

      <div className="mt-2 ms-5 rounded-md bg-muted/40 px-2.5 py-2 text-xs">
        {approval.pushHooks ? (
          <>
            <p className="mb-1 text-foreground">{messages(PUSH_HOOKS_APPROVAL_QUESTION)}</p>
            <PushHooksApprovalDetails pushHooks={approval.pushHooks} />
          </>
        ) : (
          <ApprovalText
            text={approval.detail || messages(presentation.kindLabel)}
            label={messages(presentation.detailLabel)}
          />
        )}
      </div>

      {approval.appName ? (
        <p className="mt-1.5 ms-5 text-xs text-muted-foreground wrap-anywhere">
          {approval.appName}
        </p>
      ) : null}
      {approval.reason ? (
        <p className="mt-1.5 ms-5 text-xs text-muted-foreground select-text wrap-anywhere">
          {approval.reason}
        </p>
      ) : null}
      {approval.responseCapability !== "live" ? (
        <p className="mt-1.5 ms-5 text-xs text-warning">
          <T>Provider process is gone. Open the thread to interrupt or restart it.</T>
        </p>
      ) : null}

      {feedbackOpen && approval.supportsFeedback ? (
        <div className="mt-2 ms-5 flex items-center gap-1.5">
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
            size="sm"
            variant="destructive-outline"
            disabled={!feedbackText.trim() || responding || !canRespond}
            onClick={() => void handleSubmitFeedback()}
          >
            {gt`Send & decline`}
          </Button>
        </div>
      ) : null}

      <div className="mt-2.5 ms-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ComposerPendingApprovalActions
            requestId={approval.requestId}
            isResponding={responding}
            canRespond={approval.responseCapability === "live"}
            disabled={!canRespond}
            options={approval.options}
            onRespondToApproval={handleDecision}
          />
          {approval.fullAccessOverride ? (
            <Popover>
              <PopoverTrigger openOnHover render={<InlineButton tone="muted" />}>
                {messages(FULL_ACCESS_OVERRIDE_QUESTION)}
              </PopoverTrigger>
              <PopoverPopup
                aria-label={messages(FULL_ACCESS_OVERRIDE_QUESTION)}
                tooltipStyle
                side="top"
                className="max-w-[min(22rem,calc(100vw-2rem))] whitespace-normal"
              >
                {fullAccessOverrideExplanation(approval.fullAccessOverride, messages)}
              </PopoverPopup>
            </Popover>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          {approval.supportsFeedback && approval.responseCapability === "live" ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label={gt`Decline with feedback`}
                  onClick={() => setFeedbackOpen((open) => !open)}
                />
              }
              label={gt`Decline with feedback`}
            >
              <MessageSquareReplyIcon />
            </SharedTooltipTrigger>
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt`Open thread`}
                onClick={onOpenThread}
              />
            }
            label={gt`Open thread`}
          >
            <ExternalLinkIcon />
          </SharedTooltipTrigger>
        </div>
      </div>

      {error !== null ? (
        <p role="alert" className="mt-2 ms-5 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

export function ApprovalQueuePanel({
  environmentId,
  sort,
  scopedProjectKeys,
  activeProjectScopeLabel,
  onShowAllProjects,
  onNavigate,
  compact = false,
}: {
  environmentId: EnvironmentId | "all";
  sort: ApprovalQueueSort;
  scopedProjectKeys: ReadonlySet<string> | null;
  activeProjectScopeLabel: string | null;
  onShowAllProjects: () => void;
  onNavigate?: (() => void) | undefined;
  compact?: boolean | undefined;
}) {
  const gt = useGT();
  const navigate = useNavigate();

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
    scopedProjectKeys,
    resolveProjectName: (thread) =>
      projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.title ?? null,
    resolveEnvironmentName: (envId) => environmentNameById.get(envId) ?? null,
  });

  const navigateToThread = (envId: EnvironmentId, threadId: string) => {
    onNavigate?.();
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: envId, threadId },
    });
  };

  if (queue.entries.length === 0) {
    return (
      <div className={cn("py-10", compact ? "px-3" : "px-4")}>
        <Empty size="compact">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ShieldCheckIcon />
            </EmptyMedia>
            <EmptyTitle>{gt`No pending approvals`}</EmptyTitle>
            <EmptyDescription>
              {queue.hiddenByProjectScopeCount > 0
                ? activeProjectScopeLabel
                  ? gt`No pending approvals in ${{ project: activeProjectScopeLabel }}.`
                  : gt`No pending approvals in the selected project scope.`
                : gt`All agents and delegated subagents across your connected machines are clear to run.`}
            </EmptyDescription>
          </EmptyHeader>
          {queue.hiddenByProjectScopeCount > 0 ? (
            <Button size="xs" variant="outline" onClick={onShowAllProjects}>
              {gt`${plural(
                { count: queue.hiddenByProjectScopeCount },
                {
                  one: part`${{ count: queue.hiddenByProjectScopeCount }} in other projects · Show all`,
                  other: part`${{ count: queue.hiddenByProjectScopeCount }} in other projects · Show all`,
                },
              )}`}
            </Button>
          ) : null}
        </Empty>
      </div>
    );
  }

  return (
    <div>
      <div role="list" className="divide-y divide-border/60">
        {queue.entries.map((entry) => (
          <ApprovalQueueRow
            key={entry.id}
            entry={entry}
            compact={compact}
            showEnvironmentName={environmentIdentities.length > 1}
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
      {queue.hiddenByProjectScopeCount > 0 ? (
        <div
          data-testid="approval-queue-hidden-scope-bar"
          className={cn(
            "flex items-center justify-between gap-2 border-t border-border/60 bg-muted/20 py-1.5 text-2xs text-muted-foreground",
            compact ? "px-3" : "px-4",
          )}
        >
          <span>
            {gt`${plural(
              { count: queue.hiddenByProjectScopeCount },
              {
                one: part`${{ count: queue.hiddenByProjectScopeCount }} approval in other projects`,
                other: part`${{ count: queue.hiddenByProjectScopeCount }} approvals in other projects`,
              },
            )}`}
          </span>
          <Button size="micro" variant="ghost-muted" onClick={onShowAllProjects}>
            {gt`Show all`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
