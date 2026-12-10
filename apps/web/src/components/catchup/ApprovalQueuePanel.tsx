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
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProviderApprovalDecision,
  type ProviderApprovalOption,
  type RuntimeRequestId,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { msg, part, plural, T, useGT, useMessages, type Msg } from "gt-react";
import {
  BotIcon,
  ExternalLinkIcon,
  FileCodeIcon,
  GitBranchIcon,
  MessageCircleQuestionIcon,
  MessageSquareReplyIcon,
  SendHorizontalIcon,
  ServerIcon,
  ShieldQuestionIcon,
} from "lucide-react";
import { useState, type MouseEvent as ReactMouseEvent } from "react";

import { ProjectFavicon, type ProjectFaviconProject } from "~/components/ProjectFavicon";
import { RelativeTime } from "~/components/RelativeTime";
import { ApprovalText } from "~/components/chat/ApprovalText";
import { ComposerPendingApprovalActions } from "~/components/chat/ComposerPendingApprovalActions";
import { PushHooksApprovalDetails } from "~/components/chat/PushHooksApprovalDetails";
import { Button, InlineButton } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { cn } from "~/lib/utils";
import { environmentSummaries } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { isGenericApprovalDetail, type NeedsYouEntry } from "./approvalQueue.logic";

const INTERACTIVE_ROW_TARGET_SELECTOR =
  "button, a, input, textarea, select, [role='button'], [role='menu'], [role='menuitem'], [role='menuitemradio'], [data-stop-row-open]";

export function shouldOpenCatchUpRowFromClick(event: ReactMouseEvent<HTMLElement>): boolean {
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if (typeof window !== "undefined") {
    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 0) return false;
  }
  const target = event.target;
  if (target instanceof Element && target.closest(INTERACTIVE_ROW_TARGET_SELECTOR) !== null) {
    return false;
  }
  return true;
}

const DEFAULT_ORDERED_APPROVAL_OPTIONS: ReadonlyArray<{
  readonly decision: ProviderApprovalDecision;
  readonly label: string | Msg;
}> = [
  {
    decision: "accept",
    label: msg({ context: "verb, response to an approval request" })`Approve`,
  },
  {
    decision: "decline",
    label: msg({ context: "verb, response to an approval request" })`Decline`,
  },
  { decision: "acceptForSession", label: msg("Always allow this session") },
  {
    decision: "cancel",
    label: msg({ context: "verb, response to an approval request" })`Cancel`,
  },
];

function normalizeApprovalOptions(
  providerOptions: ReadonlyArray<ProviderApprovalOption> | undefined,
  messages: ReturnType<typeof useMessages>,
): ReadonlyArray<ProviderApprovalOption> {
  const source =
    providerOptions && providerOptions.length > 0
      ? providerOptions
      : DEFAULT_ORDERED_APPROVAL_OPTIONS.map((option) => ({
          decision: option.decision,
          label: messages(option.label),
        }));
  const decisionOrder = (decision: ProviderApprovalDecision): number => {
    if (decision === "accept") return 0;
    if (decision === "decline") return 1;
    return 2;
  };
  return source.toSorted(
    (left, right) => decisionOrder(left.decision) - decisionOrder(right.decision),
  );
}

const APPROVAL_DETAIL_LABELS: Record<
  Extract<NeedsYouEntry, { readonly kind: "approval" }>["approval"]["requestKind"],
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

function NeedsYouRowMetadata({
  entry,
  project,
  kindLabel,
  kindClassName,
  showEnvironmentName,
}: {
  entry: NeedsYouEntry;
  project: ProjectFaviconProject | null;
  kindLabel: string;
  kindClassName: string;
  showEnvironmentName: boolean;
}) {
  const gt = useGT();
  return (
    <div className="mt-0.5 ms-5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
      <span className={cn("font-medium", kindClassName)}>{kindLabel}</span>
      {entry.isSubagent ? (
        <span className="inline-flex items-center gap-1">
          <BotIcon aria-hidden className="size-3 shrink-0" />
          {gt`Subagent`}
        </span>
      ) : null}
      {project ? (
        <span className="inline-flex max-w-36 items-center gap-1 truncate">
          <ProjectFavicon project={project} className="size-3 shrink-0" />
          <span className="truncate">{entry.projectName ?? project.title}</span>
        </span>
      ) : entry.projectName ? (
        <span className="max-w-36 truncate">{entry.projectName}</span>
      ) : null}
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
  );
}

function ApprovalNeedsYouRow({
  entry,
  project,
  compact,
  showEnvironmentName,
  onOpenThread,
  onOpenParent,
}: {
  entry: Extract<NeedsYouEntry, { readonly kind: "approval" }>;
  project: ProjectFaviconProject | null;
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

  const { approval, enrichment } = entry;
  const presentation = APPROVAL_DETAIL_LABELS[approval.requestKind];
  const createdAtIso = entry.createdAtMs > 0 ? new Date(entry.createdAtMs).toISOString() : null;
  const normalizedOptions = normalizeApprovalOptions(approval.options, messages);
  const enrichedFiles = enrichment?.files ?? [];
  const hasEnrichedFileList = enrichedFiles.length > 0;
  const showGenericDetailFallback = isGenericApprovalDetail(approval.detail);
  const resolvedDetail =
    !showGenericDetailFallback && approval.detail
      ? approval.detail
      : (enrichment?.fallbackDetail ?? approval.detail ?? messages(presentation.kindLabel));
  const resolvedReason = approval.reason?.trim() || enrichment?.fallbackReason || null;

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
      role="listitem"
      data-slot="approval-queue-row"
      data-needs-you-kind="approval"
      aria-label={gt`Approval from ${{ title: entry.thread.title }}`}
      onClick={(event) => {
        if (shouldOpenCatchUpRowFromClick(event)) {
          onOpenThread();
        }
      }}
      className={cn(
        "cursor-pointer border-l-2 border-l-warning transition-colors hover:bg-accent/35",
        compact ? "px-3 py-2.5" : "px-4 py-3",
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

      <NeedsYouRowMetadata
        entry={entry}
        project={project}
        kindLabel={messages(presentation.kindLabel)}
        kindClassName="text-warning-foreground"
        showEnvironmentName={showEnvironmentName}
      />

      <div className="mt-2 ms-5 rounded-md bg-muted/40 px-2.5 py-2 text-xs">
        {approval.pushHooks ? (
          <>
            <p className="mb-1 text-foreground">{messages(PUSH_HOOKS_APPROVAL_QUESTION)}</p>
            <PushHooksApprovalDetails pushHooks={approval.pushHooks} />
          </>
        ) : hasEnrichedFileList ? (
          <div className="flex flex-col gap-1.5">
            <ul className="flex flex-col gap-1">
              {enrichedFiles.map((file) => (
                <li key={file.path} className="flex items-center gap-1.5 font-mono text-2xs">
                  <FileCodeIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-foreground select-text">
                    {file.path}
                  </span>
                  {file.operation ? (
                    <span className="shrink-0 text-muted-foreground">{file.operation}</span>
                  ) : null}
                  {file.additions !== undefined || file.deletions !== undefined ? (
                    <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                      {file.additions !== undefined && file.additions > 0 ? (
                        <span className="text-success-foreground">+{file.additions}</span>
                      ) : null}
                      {file.deletions !== undefined && file.deletions > 0 ? (
                        <span className="text-error-foreground">-{file.deletions}</span>
                      ) : null}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            {enrichment?.diffPreview ? (
              <pre className="max-h-36 overflow-auto rounded bg-background/60 p-2 font-mono text-2xs leading-relaxed text-muted-foreground select-text">
                {enrichment.diffPreview}
              </pre>
            ) : null}
          </div>
        ) : (
          <ApprovalText text={resolvedDetail} label={messages(presentation.detailLabel)} />
        )}
      </div>

      {approval.appName ? (
        <p className="mt-1.5 ms-5 text-xs text-muted-foreground wrap-anywhere">
          {approval.appName}
        </p>
      ) : null}
      {resolvedReason ? (
        <p className="mt-1.5 ms-5 line-clamp-2 text-xs text-muted-foreground select-text wrap-anywhere">
          {resolvedReason}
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
            options={normalizedOptions}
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

function canInlineAnswerUserInput(userInput: ThreadPendingUserInput): boolean {
  return (
    userInput.responseCapability !== "not_resumable" &&
    userInput.questions.length === 1 &&
    !userInput.questions[0]!.multiSelect
  );
}

function UserInputNeedsYouRow({
  entry,
  project,
  compact,
  showEnvironmentName,
  onOpenThread,
  onOpenParent,
}: {
  entry: Extract<NeedsYouEntry, { readonly kind: "input" }>;
  project: ProjectFaviconProject | null;
  compact: boolean;
  showEnvironmentName: boolean;
  onOpenThread: () => void;
  onOpenParent: (() => void) | null;
}) {
  const gt = useGT();
  const canRespond = useEnvironmentScope(entry.thread.environmentId, AuthOrchestrationOperateScope);
  const respondToUserInput = useAtomCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const [responding, setResponding] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { userInput } = entry;
  const firstQuestion = userInput.questions[0] ?? null;
  const createdAtIso = entry.createdAtMs > 0 ? new Date(entry.createdAtMs).toISOString() : null;
  const inlineAnswerable = canInlineAnswerUserInput(userInput);

  const submitAnswer = async (answer: string) => {
    if (!firstQuestion || !canRespond || responding || !answer.trim()) return;
    setResponding(true);
    setError(null);
    const result = await respondToUserInput({
      environmentId: entry.thread.environmentId,
      input: {
        threadId: entry.thread.id,
        requestId: userInput.requestId,
        answers: { [firstQuestion.id]: answer.trim() },
      },
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setError(failure instanceof Error ? failure.message : gt`Failed to submit answer.`);
    } else {
      setReplyText("");
    }
    setResponding(false);
  };

  return (
    <section
      role="listitem"
      data-slot="user-input-queue-row"
      data-needs-you-kind="input"
      aria-label={gt`Input needed from ${{ title: entry.thread.title }}`}
      onClick={(event) => {
        if (shouldOpenCatchUpRowFromClick(event)) {
          onOpenThread();
        }
      }}
      className={cn(
        "cursor-pointer border-l-2 border-l-info transition-colors hover:bg-accent/35",
        compact ? "px-3 py-2.5" : "px-4 py-3",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <MessageCircleQuestionIcon
            aria-hidden
            className="mt-0.5 size-3.5 shrink-0 self-start text-info-foreground"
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

      <NeedsYouRowMetadata
        entry={entry}
        project={project}
        kindLabel={gt`Needs input`}
        kindClassName="text-info-foreground"
        showEnvironmentName={showEnvironmentName}
      />

      {firstQuestion ? (
        <div className="mt-2 ms-5 rounded-md bg-muted/40 px-2.5 py-2 text-xs">
          {firstQuestion.header ? (
            <p className="mb-0.5 text-2xs font-medium text-info-foreground">
              {firstQuestion.header}
            </p>
          ) : null}
          <p className="text-foreground/90 select-text wrap-anywhere">{firstQuestion.question}</p>
          {userInput.questions.length > 1 ? (
            <p className="mt-1 text-2xs text-muted-foreground">
              {gt`${plural(
                { count: userInput.questions.length - 1 },
                {
                  one: part`+${{ count: userInput.questions.length - 1 }} more question`,
                  other: part`+${{ count: userInput.questions.length - 1 }} more questions`,
                },
              )}`}
            </p>
          ) : null}
        </div>
      ) : null}

      {inlineAnswerable && firstQuestion ? (
        <div className="mt-2.5 ms-5 flex flex-col gap-1.5">
          {firstQuestion.options.length > 0 ? (
            <div className="flex flex-wrap items-stretch gap-1.5">
              {firstQuestion.options.map((option) => (
                <Button
                  key={option.label}
                  size="sm-multiline"
                  variant="outline"
                  disabled={responding || !canRespond}
                  onClick={() => void submitAnswer(option.label)}
                >
                  <span className="text-left text-xs leading-snug">{option.label}</span>
                </Button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                value={replyText}
                onChange={(event) => setReplyText(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void submitAnswer(replyText);
                  }
                }}
                placeholder={gt`Type your answer...`}
                disabled={responding || !canRespond}
              />
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={gt`Send answer`}
                disabled={!replyText.trim() || responding || !canRespond}
                onClick={() => void submitAnswer(replyText)}
              >
                <SendHorizontalIcon />
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-2 ms-5 flex items-center justify-between gap-2">
          <Button size="xs" variant="outline" onClick={onOpenThread}>
            {gt`Answer in thread`}
          </Button>
        </div>
      )}

      {error !== null ? (
        <p role="alert" className="mt-2 ms-5 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function SimpleNeedsYouRow({
  entry,
  project,
  compact,
  showEnvironmentName,
  onOpenThread,
  onOpenParent,
}: {
  entry: Extract<
    NeedsYouEntry,
    { readonly kind: "request" | "approval-loading" | "input-loading" }
  >;
  project: ProjectFaviconProject | null;
  compact: boolean;
  showEnvironmentName: boolean;
  onOpenThread: () => void;
  onOpenParent: (() => void) | null;
}) {
  const gt = useGT();
  const isApproval = entry.kind === "approval-loading";
  const isGuestRequest = entry.kind === "request";
  const createdAtIso = entry.createdAtMs > 0 ? new Date(entry.createdAtMs).toISOString() : null;
  const Icon = isApproval ? ShieldQuestionIcon : MessageCircleQuestionIcon;
  const kindLabel = isApproval
    ? gt`Approval`
    : entry.kind === "input-loading"
      ? gt`Needs input`
      : gt`Guest request`;
  const accentTextClass = isApproval
    ? "text-warning-foreground"
    : isGuestRequest
      ? "text-guest-foreground"
      : "text-info-foreground";
  const accentBorderClass = isApproval
    ? "border-l-warning"
    : isGuestRequest
      ? "border-l-guest"
      : "border-l-info";

  return (
    <section
      role="listitem"
      data-slot="needs-you-fallback-row"
      data-needs-you-kind={
        isApproval ? "approval" : entry.kind === "input-loading" ? "input" : "request"
      }
      onClick={(event) => {
        if (shouldOpenCatchUpRowFromClick(event)) {
          onOpenThread();
        }
      }}
      className={cn(
        "cursor-pointer border-l-2 transition-colors hover:bg-accent/35",
        accentBorderClass,
        compact ? "px-3 py-2.5" : "px-4 py-3",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <Icon
            aria-hidden
            className={cn("mt-0.5 size-3.5 shrink-0 self-start", accentTextClass)}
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

      <NeedsYouRowMetadata
        entry={entry}
        project={project}
        kindLabel={kindLabel}
        kindClassName={accentTextClass}
        showEnvironmentName={showEnvironmentName}
      />
    </section>
  );
}

export function NeedsYouEntryList({
  entries,
  onNavigate,
  compact = false,
}: {
  entries: ReadonlyArray<NeedsYouEntry>;
  onNavigate?: (() => void) | undefined;
  compact?: boolean | undefined;
}) {
  const navigate = useNavigate();
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const environmentIdentities = useAtomValue(environmentSummaries.identitiesAtom);

  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );

  const navigateToThread = (envId: EnvironmentId, threadId: string) => {
    onNavigate?.();
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: envId, threadId },
    });
  };

  if (entries.length === 0) {
    return null;
  }

  return (
    <div role="list" className="divide-y divide-border/60">
      {entries.map((entry) => {
        const project =
          projectByKey.get(`${entry.thread.environmentId}:${entry.thread.projectId}`) ?? null;
        const onOpenThread = () =>
          navigateToThread(entry.threadRef.environmentId, entry.threadRef.threadId);
        const onOpenParent = entry.parentThreadRef
          ? () =>
              navigateToThread(
                entry.parentThreadRef!.environmentId,
                entry.parentThreadRef!.threadId,
              )
          : null;

        if (entry.kind === "approval") {
          return (
            <ApprovalNeedsYouRow
              key={entry.id}
              entry={entry}
              project={project}
              compact={compact}
              showEnvironmentName={environmentIdentities.length > 1}
              onOpenThread={onOpenThread}
              onOpenParent={onOpenParent}
            />
          );
        }
        if (entry.kind === "input") {
          return (
            <UserInputNeedsYouRow
              key={entry.id}
              entry={entry}
              project={project}
              compact={compact}
              showEnvironmentName={environmentIdentities.length > 1}
              onOpenThread={onOpenThread}
              onOpenParent={onOpenParent}
            />
          );
        }
        return (
          <SimpleNeedsYouRow
            key={entry.id}
            entry={entry}
            project={project}
            compact={compact}
            showEnvironmentName={environmentIdentities.length > 1}
            onOpenThread={onOpenThread}
            onOpenParent={onOpenParent}
          />
        );
      })}
    </div>
  );
}
