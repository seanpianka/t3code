import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  ArchiveRestoreIcon,
  BellIcon,
  CheckCheckIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  InboxIcon,
  MailIcon,
  MailOpenIcon,
  MessageCircleQuestionIcon,
  RotateCcwIcon,
  ServerIcon,
  ShieldQuestionIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Kbd } from "~/components/ui/kbd";
import { ScrollArea } from "~/components/ui/scroll-area";
import { Separator } from "~/components/ui/separator";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetPopup,
  SheetTitle,
} from "~/components/ui/sheet";
import { Skeleton } from "~/components/ui/skeleton";
import { useAcknowledgeThreadWoke, useThreadActions } from "~/hooks/useThreadActions";
import { cn, isMacPlatform } from "~/lib/utils";
import { environmentSummaries } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { environmentThreadShells } from "~/state/threads";
import { useUiStateStore } from "~/uiStateStore";
import { ApprovalQueuePanel } from "./ApprovalQueuePanel";
import { pendingApprovalThreadCountAtom } from "./approvalQueueAtoms";
import {
  deriveCatchUpQueue,
  formatDurationCompact,
  formatRelativeTimeCompact,
  type CatchUpItem,
  type CatchUpKind,
  type CatchUpMode,
  type CatchUpWindow,
} from "./catchUpQueue.logic";
import { useCatchUpRecap } from "./catchUpRecaps";
import { useCatchUpStore } from "./catchUpStore";

const MAX_AUTO_RECAP_ITEMS = 20;

function kindBadgeProps(kind: CatchUpKind): {
  readonly variant: "warning" | "error" | "success" | "secondary" | "info";
  readonly icon: typeof CircleCheckIcon;
} {
  switch (kind) {
    case "approval":
      return { variant: "warning", icon: ShieldQuestionIcon };
    case "input":
      return { variant: "warning", icon: MessageCircleQuestionIcon };
    case "request":
      return { variant: "info", icon: MessageCircleQuestionIcon };
    case "limited":
      return { variant: "warning", icon: ClockIcon };
    case "failed":
      return { variant: "error", icon: CircleAlertIcon };
    case "settled":
      return { variant: "secondary", icon: CheckCheckIcon };
    case "completed":
      return { variant: "success", icon: CircleCheckIcon };
  }
}

function CatchUpQueueCard({
  item,
  index,
  selected,
  expanded,
  showEnvironmentPill,
  nowMs,
  onSelect,
  onToggleExpand,
  onOpen,
  onToggleRead,
  onToggleSettle,
  onDismiss,
  onRestore,
  projectCwd,
}: {
  item: CatchUpItem;
  index: number;
  selected: boolean;
  expanded: boolean;
  showEnvironmentPill: boolean;
  nowMs: number;
  onSelect: () => void;
  onToggleExpand: () => void;
  onOpen: () => void;
  onToggleRead: () => void;
  onToggleSettle: () => void;
  onDismiss: () => void;
  onRestore: () => void;
  projectCwd: string | undefined;
}) {
  const gt = useGT();
  const recapState = useCatchUpRecap(item, index < MAX_AUTO_RECAP_ITEMS || expanded);
  const { variant, icon: StatusIcon } = kindBadgeProps(item.kind);
  const durationLabel = formatDurationCompact(item.durationMs);
  const relativeLabel = formatRelativeTimeCompact(item.eventAtMs, nowMs);

  const statusLabel = (() => {
    switch (item.kind) {
      case "approval":
        return gt`Approval`;
      case "input":
        return gt`Needs input`;
      case "request":
        return gt`Guest request`;
      case "limited":
        return gt`Usage limit`;
      case "failed":
        return gt`Failed`;
      case "settled":
        return gt`Settled`;
      case "completed":
        return gt`Completed`;
    }
  })();

  const hasExpandableMarkdown =
    recapState.status === "ready" &&
    recapState.recap.fullMarkdown !== null &&
    recapState.recap.fullMarkdown.length > recapState.recap.excerpt.length;

  return (
    <div
      data-slot="catch-up-card"
      data-selected={selected ? "true" : undefined}
      onMouseEnter={onSelect}
      className={cn(
        "group relative rounded-xl border p-3.5 transition-colors",
        selected
          ? "border-ring/60 bg-accent/45"
          : "border-border/70 bg-card/70 hover:border-border hover:bg-accent/25",
        item.isDismissed && "opacity-65",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge size="sm" variant={variant}>
            <StatusIcon />
            {statusLabel}
          </Badge>
          {item.isUnread && !item.needsAttention ? (
            <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label={gt`Unread`} />
          ) : null}
          {showEnvironmentPill && item.environmentName ? (
            <Badge size="sm" variant="outline">
              <ServerIcon />
              <span className="max-w-28 truncate">{item.environmentName}</span>
            </Badge>
          ) : null}
          {item.projectName ? (
            <span className="max-w-36 truncate text-xs text-muted-foreground">
              {item.projectName}
            </span>
          ) : null}
          {item.thread.branch ? (
            <span className="inline-flex max-w-32 items-center gap-1 truncate text-xs text-muted-foreground/80">
              <GitBranchIcon className="size-3 shrink-0" />
              <span className="truncate">{item.thread.branch}</span>
            </span>
          ) : null}
          {item.pullRequest ? (
            <Badge size="sm" variant="outline">
              <PullRequestGlyph.pullRequest />
              <span>#{item.pullRequest.number}</span>
            </Badge>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          {durationLabel ? <span>{durationLabel}</span> : null}
          {durationLabel ? <span aria-hidden>·</span> : null}
          <span>{relativeLabel}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={onOpen}
        className="mt-1.5 block w-full cursor-pointer text-left text-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:underline"
      >
        <span className="line-clamp-1">{item.thread.title || gt`Untitled thread`}</span>
      </button>

      <div className="mt-2">
        {recapState.status === "loading" ? (
          <div className="flex flex-col gap-1.5 py-0.5">
            <Skeleton className="h-3.5 w-11/12" />
            <Skeleton className="h-3.5 w-3/4" />
          </div>
        ) : recapState.status === "ready" ? (
          expanded && recapState.recap.fullMarkdown ? (
            <div className="max-h-72 overflow-y-auto rounded-lg border border-border/60 bg-background/70 p-2.5 text-xs">
              <ChatMarkdown
                text={recapState.recap.fullMarkdown}
                cwd={projectCwd}
                environmentId={item.thread.environmentId}
                threadRef={scopeThreadRef(item.thread.environmentId, item.thread.id)}
              />
            </div>
          ) : recapState.recap.excerpt ? (
            <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
              {recapState.recap.excerpt}
            </p>
          ) : (
            <p className="text-xs italic text-muted-foreground/75">
              {gt`No assistant summary available for this run.`}
            </p>
          )
        ) : (
          <p className="text-xs italic text-muted-foreground/75">
            {item.thread.runtime?.lastError?.trim() || gt`Open thread to view full details.`}
          </p>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button size="xs" variant="secondary" onClick={onOpen}>
            <ExternalLinkIcon />
            {gt`Open`}
          </Button>
          {hasExpandableMarkdown ? (
            <Button size="xs" variant="ghost-muted" onClick={onToggleExpand}>
              {expanded ? <ChevronUpIcon /> : <ChevronDownIcon />}
              {expanded ? gt`Less` : gt`Full reply`}
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-0.5">
          {!item.needsAttention ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={item.isUnread ? gt`Mark as read` : gt`Mark as unread`}
                  onClick={onToggleRead}
                />
              }
              label={item.isUnread ? gt`Mark read (m)` : gt`Mark unread (m)`}
            >
              {item.isUnread ? <MailOpenIcon /> : <MailIcon />}
            </SharedTooltipTrigger>
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={item.isSettled ? gt`Move to Active` : gt`Settle thread`}
                onClick={onToggleSettle}
              />
            }
            label={item.isSettled ? gt`Unsettle (e)` : gt`Settle (e)`}
          >
            {item.isSettled ? <ArchiveRestoreIcon /> : <CheckIcon />}
          </SharedTooltipTrigger>
          {item.isDismissed ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`Restore notification`}
                  onClick={onRestore}
                />
              }
              label={gt`Restore (d)`}
            >
              <RotateCcwIcon />
            </SharedTooltipTrigger>
          ) : (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`Dismiss from catch-up`}
                  onClick={onDismiss}
                />
              }
              label={gt`Dismiss (d)`}
            >
              <XIcon />
            </SharedTooltipTrigger>
          )}
        </div>
      </div>
    </div>
  );
}

function CatchUpSheetContent() {
  const gt = useGT();
  const navigate = useNavigate();
  const {
    mode,
    timeWindow,
    environmentId,
    showDismissed,
    dismissedByThreadKey,
    closeCatchUp,
    setMode,
    setTimeWindow,
    setEnvironmentId,
    setShowDismissed,
    dismissThread,
    undismissThread,
    clearDismissed,
  } = useCatchUpStore();

  const threads = useAtomValue(environmentThreadShells.navigationThreadShellsAtom);
  const pendingApprovalCount = useAtomValue(pendingApprovalThreadCountAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const environmentIdentities = useAtomValue(environmentSummaries.identitiesAtom);
  const localVisitedAtByKey = useUiStateStore((state) => state.threadLastVisitedAtById);
  const acknowledgeThreadVisited = useAcknowledgeThreadWoke();
  const { markThreadUnread, settleThread, unsettleThread } = useThreadActions();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refresh relative timestamps every 30s while sheet is open
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const environmentNameById = new Map(
    environmentIdentities.map((identity) => [identity.environmentId, identity.label] as const),
  );

  const queue = deriveCatchUpQueue({
    threads,
    nowMs,
    mode,
    timeWindow,
    environmentId,
    showDismissed,
    localVisitedAtByKey,
    dismissedByThreadKey,
    resolveProjectName: (thread) =>
      projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.title ?? null,
    resolveEnvironmentName: (envId) => environmentNameById.get(envId) ?? null,
  });

  const activeSelectedIndex = (() => {
    if (queue.items.length === 0) return -1;
    if (selectedKey === null) return 0;
    const found = queue.items.findIndex((item) => item.key === selectedKey);
    return found === -1 ? 0 : found;
  })();
  const selectedItem = activeSelectedIndex >= 0 ? (queue.items[activeSelectedIndex] ?? null) : null;

  const openThread = (item: CatchUpItem) => {
    closeCatchUp();
    void navigate({
      to: "/$environmentId/$threadId",
      params: {
        environmentId: item.thread.environmentId,
        threadId: item.thread.id,
      },
    });
  };

  const toggleRead = (item: CatchUpItem) => {
    const ref = scopeThreadRef(item.thread.environmentId, item.thread.id);
    if (item.isUnread) {
      acknowledgeThreadVisited(ref, new Date().toISOString());
    } else {
      markThreadUnread(ref);
    }
  };

  const toggleSettle = (item: CatchUpItem) => {
    const ref = scopeThreadRef(item.thread.environmentId, item.thread.id);
    if (item.isSettled) {
      void unsettleThread(ref);
    } else {
      void settleThread(ref);
    }
  };

  const toggleExpand = (key: string) => {
    setExpandedKeys((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const markAllVisibleRead = () => {
    const visitedAt = new Date().toISOString();
    for (const item of queue.items) {
      if (item.isUnread && !item.needsAttention) {
        acknowledgeThreadVisited(
          scopeThreadRef(item.thread.environmentId, item.thread.id),
          visitedAt,
        );
      }
    }
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keyboard triage shortcuts while Catch-Up sheet is open
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }

      if (event.key === "ArrowDown" || event.key === "j") {
        if (queue.items.length === 0) return;
        event.preventDefault();
        const nextIndex = Math.min(queue.items.length - 1, activeSelectedIndex + 1);
        const nextItem = queue.items[nextIndex];
        if (nextItem) setSelectedKey(nextItem.key);
        return;
      }
      if (event.key === "ArrowUp" || event.key === "k") {
        if (queue.items.length === 0) return;
        event.preventDefault();
        const prevIndex = Math.max(0, activeSelectedIndex - 1);
        const prevItem = queue.items[prevIndex];
        if (prevItem) setSelectedKey(prevItem.key);
        return;
      }
      if (!selectedItem) return;
      if (event.key === "Enter") {
        event.preventDefault();
        openThread(selectedItem);
      } else if (event.key === " ") {
        event.preventDefault();
        toggleExpand(selectedItem.key);
      } else if (event.key === "m") {
        if (!selectedItem.needsAttention) {
          event.preventDefault();
          toggleRead(selectedItem);
        }
      } else if (event.key === "e") {
        event.preventDefault();
        toggleSettle(selectedItem);
      } else if (event.key === "d") {
        event.preventDefault();
        if (selectedItem.isDismissed) {
          undismissThread(selectedItem.key);
        } else {
          dismissThread(selectedItem.key, selectedItem.eventAtIso);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  const isApprovalsMode = mode === "approvals";
  const markableUnreadCount = isApprovalsMode
    ? 0
    : queue.items.filter((item) => item.isUnread && !item.needsAttention).length;
  const showEnvironmentFilter =
    environmentIdentities.length > 1 &&
    (queue.environmentOptions.length > 1 || environmentId !== "all" || isApprovalsMode);
  const isMac = isMacPlatform(navigator.platform);
  const shortcutLabel = isMac ? "⌘⇧U" : "Ctrl+Shift+U";
  const approvalsShortcutLabel = isMac ? "⌘⇧Y" : "Ctrl+Shift+Y";

  const modeTabs: ReadonlyArray<{
    readonly value: CatchUpMode;
    readonly label: string;
    readonly count: number;
  }> = [
    { value: "unread", label: gt`Unread`, count: queue.unreadCount },
    { value: "approvals", label: gt`Approvals`, count: pendingApprovalCount },
    { value: "recent", label: gt`Recent`, count: queue.recentSettledCount },
    { value: "attention", label: gt`Attention`, count: queue.attentionCount },
  ];

  const windowOptions: ReadonlyArray<{ readonly value: CatchUpWindow; readonly label: string }> = [
    { value: "15m", label: gt`15m` },
    { value: "1h", label: gt`1h` },
    { value: "4h", label: gt`4h` },
    { value: "today", label: gt`Today` },
    { value: "all", label: gt`All` },
  ];

  const environmentFilterOptions = isApprovalsMode
    ? environmentIdentities.map((identity) => ({
        environmentId: identity.environmentId,
        label: identity.label,
        count: null as number | null,
      }))
    : queue.environmentOptions;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <div className="flex items-start justify-between gap-3 pr-8">
          <div className="min-w-0">
            <SheetTitle>
              <span className="inline-flex items-center gap-2">
                {isApprovalsMode ? (
                  <ShieldQuestionIcon className="size-4 text-warning-foreground" />
                ) : (
                  <BellIcon className="size-4 text-muted-foreground" />
                )}
                <span>{isApprovalsMode ? gt`Approval Queue` : gt`Catch-Up Queue`}</span>
                {isApprovalsMode ? (
                  pendingApprovalCount > 0 ? (
                    <Badge size="sm" variant="warning">
                      {pendingApprovalCount}
                    </Badge>
                  ) : null
                ) : queue.unreadCount > 0 ? (
                  <Badge size="sm" variant="default">
                    {queue.unreadCount}
                  </Badge>
                ) : null}
              </span>
            </SheetTitle>
            <SheetDescription>
              {isApprovalsMode
                ? gt`Approve, decline, or redirect blocked agents and subagents across all connected machines.`
                : gt`Review threads that finished, settled, or requested input while you were away.`}
            </SheetDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {markableUnreadCount > 0 ? (
              <Button size="xs" variant="outline" onClick={markAllVisibleRead}>
                <CheckCheckIcon />
                {gt`Mark all read`}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-muted/60 p-0.5">
            {modeTabs.map((tab) => (
              <Button
                key={tab.value}
                size="xs"
                variant={mode === tab.value ? "secondary" : "ghost-muted"}
                onClick={() => setMode(tab.value)}
              >
                <span>{tab.label}</span>
                {tab.value !== "recent" && tab.count > 0 ? (
                  <span className="text-2xs opacity-75 tabular-nums">{tab.count}</span>
                ) : null}
              </Button>
            ))}
          </div>

          {isApprovalsMode ? null : (
            <div className="inline-flex items-center gap-0.5">
              {windowOptions.map((option) => (
                <Button
                  key={option.value}
                  size="micro"
                  variant={timeWindow === option.value ? "secondary" : "ghost-muted"}
                  onClick={() => setTimeWindow(option.value)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          )}
        </div>

        {showEnvironmentFilter ? (
          <div className="flex flex-wrap items-center gap-1">
            <Button
              size="micro"
              variant={environmentId === "all" ? "secondary" : "ghost-muted"}
              onClick={() => setEnvironmentId("all")}
            >
              {gt`All machines`}
            </Button>
            {environmentFilterOptions.map((option) => (
              <Button
                key={option.environmentId}
                size="micro"
                variant={environmentId === option.environmentId ? "secondary" : "ghost-muted"}
                onClick={() => setEnvironmentId(option.environmentId)}
              >
                <ServerIcon />
                <span>{option.label}</span>
                {option.count !== null ? (
                  <span className="opacity-70 tabular-nums">{option.count}</span>
                ) : null}
              </Button>
            ))}
          </div>
        ) : null}
      </SheetHeader>

      <Separator />

      <ScrollArea className="min-h-0 flex-1">
        <div ref={listRef} className="flex flex-col gap-2.5 p-4">
          {isApprovalsMode ? (
            <ApprovalQueuePanel
              environmentId={environmentId}
              nowMs={nowMs}
              onCloseSheet={closeCatchUp}
            />
          ) : queue.items.length === 0 ? (
            <Empty size="compact">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <InboxIcon />
                </EmptyMedia>
                <EmptyTitle>{gt`All caught up`}</EmptyTitle>
                <EmptyDescription>
                  {mode === "unread"
                    ? gt`No unread completions or pending requests in this time window.`
                    : mode === "attention"
                      ? gt`No threads are waiting for approval, input, or recovery.`
                      : gt`No threads finished or settled in this time window.`}
                </EmptyDescription>
              </EmptyHeader>
              {timeWindow !== "all" ? (
                <Button size="xs" variant="outline" onClick={() => setTimeWindow("all")}>
                  {gt`Show all time`}
                </Button>
              ) : mode === "unread" ? (
                <Button size="xs" variant="outline" onClick={() => setMode("recent")}>
                  {gt`Browse recent completions`}
                </Button>
              ) : null}
            </Empty>
          ) : (
            queue.items.map((item, index) => (
              <CatchUpQueueCard
                key={item.key}
                item={item}
                index={index}
                selected={index === activeSelectedIndex}
                expanded={expandedKeys.has(item.key)}
                showEnvironmentPill={environmentIdentities.length > 1}
                nowMs={nowMs}
                onSelect={() => setSelectedKey(item.key)}
                onToggleExpand={() => toggleExpand(item.key)}
                onOpen={() => openThread(item)}
                onToggleRead={() => toggleRead(item)}
                onToggleSettle={() => toggleSettle(item)}
                onDismiss={() => dismissThread(item.key, item.eventAtIso)}
                onRestore={() => undismissThread(item.key)}
                projectCwd={
                  projectByKey.get(`${item.thread.environmentId}:${item.thread.projectId}`)
                    ?.workspaceRoot
                }
              />
            ))
          )}
        </div>
      </ScrollArea>

      <Separator />

      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-muted-foreground">
        {isApprovalsMode ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <Kbd>{approvalsShortcutLabel}</Kbd>
              <span>{gt`Approvals`}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>{shortcutLabel}</Kbd>
              <span>{gt`Catch-Up`}</span>
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <Kbd>j</Kbd>
              <Kbd>k</Kbd>
              <span>{gt`Navigate`}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>Enter</Kbd>
              <span>{gt`Open`}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>e</Kbd>
              <span>{gt`Settle`}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>d</Kbd>
              <span>{gt`Dismiss`}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>{shortcutLabel}</Kbd>
            </span>
          </div>
        )}

        {!isApprovalsMode && (queue.dismissedCount > 0 || showDismissed) ? (
          <div className="flex items-center gap-1">
            <Button
              size="micro"
              variant="ghost-muted"
              onClick={() => setShowDismissed(!showDismissed)}
            >
              {showDismissed
                ? gt`Hide dismissed`
                : gt`Show dismissed (${{ count: queue.dismissedCount }})`}
            </Button>
            {showDismissed ? (
              <Button size="micro" variant="ghost-muted" onClick={clearDismissed}>
                {gt`Restore all`}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function CatchUpSheetHost() {
  const open = useCatchUpStore((state) => state.open);
  const mode = useCatchUpStore((state) => state.mode);
  const setOpen = useCatchUpStore((state) => state.setOpen);
  const openCatchUp = useCatchUpStore((state) => state.openCatchUp);
  const closeCatchUp = useCatchUpStore((state) => state.closeCatchUp);
  const toggleCatchUp = useCatchUpStore((state) => state.toggleCatchUp);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register global Mod+Shift+U (Catch-Up) and Mod+Shift+Y (Approvals) shortcuts
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.repeat) return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("[data-keybinding-capture]")
      ) {
        return;
      }
      const mod = isMacPlatform(navigator.platform)
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (mod && event.shiftKey && !event.altKey) {
        const lower = event.key.toLowerCase();
        if (lower === "u") {
          event.preventDefault();
          event.stopPropagation();
          toggleCatchUp();
        } else if (lower === "y") {
          event.preventDefault();
          event.stopPropagation();
          if (open && mode === "approvals") {
            closeCatchUp();
          } else {
            openCatchUp({ mode: "approvals" });
          }
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [closeCatchUp, mode, open, openCatchUp, toggleCatchUp]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetPopup side="right" variant="inset" className="max-w-xl">
        {open ? <CatchUpSheetContent /> : null}
      </SheetPopup>
    </Sheet>
  );
}
