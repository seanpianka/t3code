import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { part, plural, T, useGT } from "gt-react";
import {
  ArchiveRestoreIcon,
  ArrowDownUpIcon,
  CheckCheckIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  FolderIcon,
  GitBranchIcon,
  InboxIcon,
  MailIcon,
  MailOpenIcon,
  MessageCircleQuestionIcon,
  PanelLeftIcon,
  PanelRightIcon,
  RotateCcwIcon,
  ServerIcon,
  ShieldQuestionIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { RelativeTime } from "~/components/RelativeTime";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Kbd } from "~/components/ui/kbd";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "~/components/ui/menu";
import { ScrollArea } from "~/components/ui/scroll-area";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "~/components/ui/sheet";
import { useSidebar } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useResizeDrag } from "~/hooks/useResizeDrag";
import { useClientSettings } from "~/hooks/useSettings";
import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { useAcknowledgeThreadWoke, useThreadActions } from "~/hooks/useThreadActions";
import { cn, isMacPlatform } from "~/lib/utils";
import { usePanelAnimationSettings } from "~/panelAnimations";
import { useAllEnvironmentProjectSnapshotsReady } from "~/state/entities";
import { environmentSummaries } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { environmentThreadShells } from "~/state/threads";
import { useUiStateStore } from "~/uiStateStore";
import { ApprovalQueuePanel } from "./ApprovalQueuePanel";
import { CatchUpHiddenScopeBar, CatchUpHiddenScopeEmptyAction } from "./CatchUpHiddenScopeNotice";
import { selectThreadsWithPendingApprovals, type ApprovalQueueSort } from "./approvalQueue.logic";
import {
  deriveCatchUpQueue,
  formatDurationCompact,
  resolveCatchUpSidebarProjectScope,
  type CatchUpItem,
  type CatchUpKind,
  type CatchUpMode,
  type CatchUpWindow,
} from "./catchUpQueue.logic";
import { useCatchUpRecap } from "./catchUpRecaps";
import {
  CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH,
  CATCH_UP_RIGHT_PANE_MAX_WIDTH,
  CATCH_UP_RIGHT_PANE_MIN_WIDTH,
  useCatchUpStore,
  type CatchUpProjectScope,
} from "./catchUpStore";

const MAX_AUTO_RECAP_ITEMS = 20;

function kindPresentation(kind: CatchUpKind): {
  readonly icon: typeof CircleCheckIcon;
  readonly iconClassName: string;
  readonly textClassName: string;
} {
  switch (kind) {
    case "approval":
      return {
        icon: ShieldQuestionIcon,
        iconClassName: "text-warning-foreground",
        textClassName: "text-warning-foreground font-medium",
      };
    case "input":
      return {
        icon: MessageCircleQuestionIcon,
        iconClassName: "text-warning-foreground",
        textClassName: "text-warning-foreground font-medium",
      };
    case "request":
      return {
        icon: MessageCircleQuestionIcon,
        iconClassName: "text-guest-foreground",
        textClassName: "text-guest-foreground font-medium",
      };
    case "limited":
      return {
        icon: ClockIcon,
        iconClassName: "text-warning-foreground",
        textClassName: "text-warning-foreground font-medium",
      };
    case "failed":
      return {
        icon: CircleAlertIcon,
        iconClassName: "text-destructive",
        textClassName: "text-destructive font-medium",
      };
    case "settled":
      return {
        icon: CheckCheckIcon,
        iconClassName: "text-muted-foreground",
        textClassName: "text-muted-foreground",
      };
    case "completed":
      return {
        icon: CircleCheckIcon,
        iconClassName: "text-success-foreground",
        textClassName: "text-muted-foreground",
      };
  }
}

function CatchUpQueueRow({
  item,
  index,
  selected,
  expanded,
  compact,
  showEnvironmentName,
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
  compact: boolean;
  showEnvironmentName: boolean;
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
  const { icon: StatusIcon, iconClassName, textClassName } = kindPresentation(item.kind);
  const durationLabel = formatDurationCompact(item.durationMs);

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
      role="listitem"
      data-slot="catch-up-row"
      data-catch-up-row={item.key}
      data-selected={selected ? "true" : undefined}
      onMouseEnter={onSelect}
      className={cn(
        "group/catchup-row relative transition-colors",
        compact ? "px-3 py-2.5" : "px-4 py-3",
        item.needsAttention && "border-l-2 border-l-warning",
        selected ? "bg-accent/55" : "hover:bg-accent/35",
        item.isDismissed && "opacity-60",
      )}
    >
      <div className="flex items-start gap-2">
        <StatusIcon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0", iconClassName)} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpen}
              className="min-w-0 flex-1 cursor-pointer truncate text-left text-sm font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:underline"
            >
              {item.thread.title || gt`Untitled thread`}
            </button>
            {item.isUnread && !item.needsAttention ? (
              <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label={gt`Unread`} />
            ) : null}
            <span className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground tabular-nums">
              <RelativeTime timestamp={item.eventAtIso} />
            </span>
          </div>

          <div className="mt-0.5 flex min-h-6 items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
              <span className={textClassName}>{statusLabel}</span>
              {item.projectName ? (
                <span className="max-w-36 truncate">{item.projectName}</span>
              ) : null}
              {item.thread.branch ? (
                <span className="inline-flex max-w-28 items-center gap-0.5 truncate">
                  <GitBranchIcon aria-hidden className="size-2.5 shrink-0" />
                  <span className="truncate">{item.thread.branch}</span>
                </span>
              ) : null}
              {item.pullRequest ? (
                <span className="inline-flex items-center gap-0.5 tabular-nums">
                  <PullRequestGlyph.pullRequest className="size-2.5 shrink-0" />
                  <span>#{item.pullRequest.number}</span>
                </span>
              ) : null}
              {showEnvironmentName && item.environmentName ? (
                <span className="inline-flex max-w-24 items-center gap-0.5 truncate">
                  <ServerIcon aria-hidden className="size-2.5 shrink-0" />
                  <span className="truncate">{item.environmentName}</span>
                </span>
              ) : null}
              {durationLabel ? <span className="tabular-nums">{durationLabel}</span> : null}
            </div>

            <div
              className={cn(
                "flex shrink-0 items-center gap-0.5 transition-opacity",
                selected
                  ? "opacity-100"
                  : "opacity-0 group-focus-within/catchup-row:opacity-100 group-hover/catchup-row:opacity-100",
              )}
            >
              {hasExpandableMarkdown ? (
                <SharedTooltipTrigger
                  render={
                    <Button
                      size="icon-xs"
                      variant="ghost-muted"
                      aria-label={expanded ? gt`Collapse reply` : gt`Expand full reply`}
                      onClick={onToggleExpand}
                    />
                  }
                  label={expanded ? gt`Collapse (Space)` : gt`Full reply (Space)`}
                >
                  {expanded ? <ChevronUpIcon /> : <ChevronDownIcon />}
                </SharedTooltipTrigger>
              ) : null}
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

          <div className="mt-1">
            {recapState.status === "loading" ? (
              <div className="flex flex-col gap-1 py-0.5">
                <Skeleton className="h-3 w-11/12" />
                <Skeleton className="h-3 w-3/4" />
              </div>
            ) : recapState.status === "ready" ? (
              expanded && recapState.recap.fullMarkdown ? (
                <div className="mt-1.5 border-l-2 border-border pl-3 text-xs">
                  <ScrollArea scrollFade focusRing={false} className="max-h-72">
                    <div className="min-w-0 pr-2">
                      <ChatMarkdown
                        text={recapState.recap.fullMarkdown}
                        cwd={projectCwd}
                        environmentId={item.thread.environmentId}
                        threadRef={scopeThreadRef(item.thread.environmentId, item.thread.id)}
                      />
                    </div>
                  </ScrollArea>
                </div>
              ) : recapState.recap.excerpt ? (
                <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {recapState.recap.excerpt}
                </p>
              ) : null
            ) : item.thread.runtime?.lastError?.trim() ? (
              <p className="line-clamp-2 text-xs text-destructive/90">
                {item.thread.runtime.lastError.trim()}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

type CatchUpSurfacePlacement = "right" | "left" | "sheet";

function useCatchUpProjectScope() {
  const projectScope = useCatchUpStore((state) => state.projectScope);
  const sidebarProjectScopeKeys = useUiStateStore((state) => state.sidebarProjectScopeKeys);
  const projectGroups = useSidebarProjectGroups();
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const allProjectSnapshotsReady = useAllEnvironmentProjectSnapshotsReady();
  const allProjectConfigsReady = useAtomValue(environmentProjects.projectConfigsReadyAtom);

  const resolved = resolveCatchUpSidebarProjectScope({
    groups: projectGroups,
    sidebarProjectScopeKeys,
    settings: projectGroupingSettings,
    canClearMissingScope: allProjectSnapshotsReady && allProjectConfigsReady,
  });

  const hasSidebarProjectFilter = resolved.scopedProjectKeys !== null;
  const effectiveScopedProjectKeys =
    projectScope === "follow-sidebar" ? resolved.scopedProjectKeys : null;

  return {
    projectScope,
    hasSidebarProjectFilter,
    effectiveScopedProjectKeys,
    projectNames: resolved.projectNames,
  };
}

function CatchUpQueueSurface({
  placement,
  surfaceRef,
}: {
  placement: CatchUpSurfacePlacement;
  surfaceRef?: RefObject<HTMLDivElement | null> | undefined;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const {
    mode,
    timeWindow,
    environmentId,
    showDismissed,
    dismissedByThreadKey,
    dockPlacement,
    closeCatchUp,
    setMode,
    setTimeWindow,
    setEnvironmentId,
    setShowDismissed,
    setProjectScope,
    toggleDockPlacement,
    dismissThread,
    undismissThread,
    clearDismissed,
  } = useCatchUpStore();

  const { projectScope, hasSidebarProjectFilter, effectiveScopedProjectKeys, projectNames } =
    useCatchUpProjectScope();
  const singleProjectName = projectNames.length === 1 ? projectNames[0]! : null;
  const projectCount = projectNames.length;

  const threads = useAtomValue(environmentThreadShells.navigationThreadShellsAtom);
  const allThreads = useAtomValue(environmentThreadShells.threadShellsAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const environmentIdentities = useAtomValue(environmentSummaries.identitiesAtom);
  const localVisitedAtByKey = useUiStateStore((state) => state.threadLastVisitedAtById);
  const acknowledgeThreadVisited = useAcknowledgeThreadWoke();
  const { markThreadUnread, settleThread, unsettleThread } = useThreadActions();
  const nowMinute = useNowMinute();
  const parsedNowMs = Date.parse(nowMinute);
  const nowMs = Number.isFinite(parsedNowMs) ? parsedNowMs : 0;

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [approvalSort, setApprovalSort] = useState<ApprovalQueueSort>("oldest");
  const listRef = useRef<HTMLDivElement>(null);

  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const environmentNameById = new Map(
    environmentIdentities.map((identity) => [identity.environmentId, identity.label] as const),
  );

  const scopedPendingApprovalCount = selectThreadsWithPendingApprovals(allThreads).filter(
    (thread) =>
      effectiveScopedProjectKeys === null ||
      effectiveScopedProjectKeys.has(`${thread.environmentId}:${thread.projectId}`),
  ).length;

  const queue = deriveCatchUpQueue({
    threads,
    nowMs,
    mode,
    timeWindow,
    environmentId,
    showDismissed,
    localVisitedAtByKey,
    dismissedByThreadKey,
    scopedProjectKeys: effectiveScopedProjectKeys,
    resolveProjectName: (thread) =>
      projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.title ?? null,
    resolveEnvironmentName: (envId) => environmentNameById.get(envId) ?? null,
  });

  const isApprovalsMode = mode === "approvals";
  const isCompact = placement === "left";
  const activeSelectedIndex = (() => {
    if (queue.items.length === 0) return -1;
    if (selectedKey === null) return 0;
    const found = queue.items.findIndex((item) => item.key === selectedKey);
    return found === -1 ? 0 : found;
  })();
  const selectedItem = activeSelectedIndex >= 0 ? (queue.items[activeSelectedIndex] ?? null) : null;

  const openThread = (item: CatchUpItem) => {
    if (placement === "sheet") {
      closeCatchUp();
    }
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

  const scrollRowIntoView = (key: string) => {
    const container = listRef.current;
    if (!container) return;
    const rows = container.querySelectorAll<HTMLElement>("[data-catch-up-row]");
    for (const row of rows) {
      if (row.dataset.catchUpRow === key) {
        row.scrollIntoView({ block: "nearest" });
        break;
      }
    }
  };

  const handleTriageKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (event.key === "Escape") {
      if (event.defaultPrevented || event.repeat) return;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest(
            "input, textarea, select, [role='menu'], [role='menuitem'], [role='menuitemradio']",
          ) !== null)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      closeCatchUp();
      return;
    }
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest(
          "input, textarea, select, button, a, [role='menu'], [role='menuitem'], [role='menuitemradio'], [role='tab']",
        ) !== null)
    ) {
      return;
    }
    if (isApprovalsMode) return;

    if (event.key === "ArrowDown" || event.key === "j") {
      if (queue.items.length === 0) return;
      event.preventDefault();
      const nextIndex = Math.min(queue.items.length - 1, activeSelectedIndex + 1);
      const nextItem = queue.items[nextIndex];
      if (nextItem) {
        setSelectedKey(nextItem.key);
        scrollRowIntoView(nextItem.key);
      }
      return;
    }
    if (event.key === "ArrowUp" || event.key === "k") {
      if (queue.items.length === 0) return;
      event.preventDefault();
      const prevIndex = Math.max(0, activeSelectedIndex - 1);
      const prevItem = queue.items[prevIndex];
      if (prevItem) {
        setSelectedKey(prevItem.key);
        scrollRowIntoView(prevItem.key);
      }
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
    { value: "approvals", label: gt`Approvals`, count: scopedPendingApprovalCount },
    { value: "attention", label: gt`Attention`, count: queue.attentionCount },
    { value: "recent", label: gt`Recent`, count: queue.recentSettledCount },
  ];

  const windowOptions: ReadonlyArray<{ readonly value: CatchUpWindow; readonly label: string }> = [
    { value: "15m", label: gt`15m` },
    { value: "1h", label: gt`1h` },
    { value: "4h", label: gt`4h` },
    { value: "today", label: gt`Today` },
    { value: "all", label: gt`All time` },
  ];
  const activeWindowLabel =
    windowOptions.find((option) => option.value === timeWindow)?.label ?? gt`All time`;

  const environmentFilterOptions = isApprovalsMode
    ? environmentIdentities.map((identity) => ({
        environmentId: identity.environmentId,
        label: identity.label,
        count: null as number | null,
      }))
    : queue.environmentOptions;
  const activeEnvironmentLabel =
    environmentId === "all"
      ? gt`All machines`
      : (environmentNameById.get(environmentId) ?? environmentId);

  const headerCount = isApprovalsMode ? scopedPendingApprovalCount : queue.unreadCount;
  const dockToggleLabel = dockPlacement === "right" ? gt`Dock in left sidebar` : gt`Dock on right`;
  const hasDismissedControls = !isApprovalsMode && (queue.dismissedCount > 0 || showDismissed);
  const hasHiddenByProjectScope =
    effectiveScopedProjectKeys !== null && queue.hiddenByProjectScopeCount > 0;

  return (
    <div
      ref={surfaceRef}
      data-slot="catch-up-surface"
      tabIndex={-1}
      onKeyDown={handleTriageKeyDown}
      className="flex min-h-0 min-w-0 flex-1 flex-col outline-none"
    >
      <div
        className={cn(
          "flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border/70",
          isCompact ? "px-3" : "px-4",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium text-foreground">
            {isApprovalsMode ? gt`Approvals` : gt`Catch-Up`}
          </span>
          {headerCount > 0 ? (
            <span
              className={cn(
                "text-xs tabular-nums",
                isApprovalsMode ? "font-medium text-warning-foreground" : "text-muted-foreground",
              )}
            >
              {headerCount}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {markableUnreadCount > 0 ? (
            isCompact ? (
              <SharedTooltipTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost-muted"
                    aria-label={gt`Mark all read`}
                    onClick={markAllVisibleRead}
                  />
                }
                label={gt`Mark all read`}
              >
                <CheckCheckIcon />
              </SharedTooltipTrigger>
            ) : (
              <Button size="xs" variant="ghost-muted" onClick={markAllVisibleRead}>
                <CheckCheckIcon />
                {gt`Mark all read`}
              </Button>
            )
          ) : null}
          {placement !== "sheet" ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  data-testid="catch-up-dock-toggle"
                  aria-label={dockToggleLabel}
                  onClick={toggleDockPlacement}
                />
              }
              label={dockToggleLabel}
            >
              {dockPlacement === "right" ? <PanelLeftIcon /> : <PanelRightIcon />}
            </SharedTooltipTrigger>
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt({ context: "button, closes the panel" })`Close`}
                onClick={closeCatchUp}
              />
            }
            label={gt({ context: "button, closes the panel" })`Close`}
          >
            <XIcon />
          </SharedTooltipTrigger>
        </div>
      </div>

      <div
        className={cn(
          "flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 py-2",
          isCompact ? "px-3" : "px-4",
        )}
      >
        <div className="min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <ToggleGroup
            variant="segmented"
            value={[mode]}
            onValueChange={(nextValues) => {
              const next = nextValues[0] as CatchUpMode | undefined;
              if (next) setMode(next);
            }}
          >
            {modeTabs.map((tab) => (
              <Toggle key={tab.value} value={tab.value}>
                <span>{tab.label}</span>
                {tab.value !== "recent" && tab.count > 0 ? (
                  <span
                    className={cn(
                      "text-2xs tabular-nums",
                      tab.value === "approvals" ? "text-warning-foreground" : "opacity-70",
                    )}
                  >
                    {tab.count}
                  </span>
                ) : null}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {hasSidebarProjectFilter && projectCount > 0 ? (
            <Menu>
              <MenuTrigger
                data-testid="catch-up-project-scope-trigger"
                aria-label={
                  projectScope === "follow-sidebar"
                    ? singleProjectName !== null
                      ? gt`Project scope: ${{ project: singleProjectName }}`
                      : gt`Project scope: ${plural(
                          { count: projectCount },
                          {
                            one: part`${{ count: projectCount }} project`,
                            other: part`${{ count: projectCount }} projects`,
                          },
                        )}`
                    : gt`Project scope: All projects`
                }
                render={<Button size="xs" variant="ghost-muted" />}
              >
                <FolderIcon aria-hidden className="size-3" />
                <span className="max-w-24 truncate">
                  {projectScope === "follow-sidebar"
                    ? (singleProjectName ??
                      gt`${plural(
                        { count: projectCount },
                        {
                          one: part`${{ count: projectCount }} project`,
                          other: part`${{ count: projectCount }} projects`,
                        },
                      )}`)
                    : gt`All projects`}
                </span>
                <ChevronDownIcon aria-hidden className="size-3 text-muted-foreground/70" />
              </MenuTrigger>
              <MenuPopup align="end" side="bottom">
                <MenuRadioGroup
                  value={projectScope}
                  onValueChange={(next) => setProjectScope(next as CatchUpProjectScope)}
                >
                  <MenuRadioItem value="follow-sidebar">
                    {singleProjectName !== null
                      ? gt`Follow sidebar (${{ project: singleProjectName }})`
                      : gt`Follow sidebar (${plural(
                          { count: projectCount },
                          {
                            one: part`${{ count: projectCount }} project`,
                            other: part`${{ count: projectCount }} projects`,
                          },
                        )})`}
                  </MenuRadioItem>
                  <MenuRadioItem value="all">{gt`All projects`}</MenuRadioItem>
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
          ) : null}

          {isApprovalsMode ? (
            <Button
              size="xs"
              variant="ghost-muted"
              onClick={() =>
                setApprovalSort((current) => (current === "oldest" ? "newest" : "oldest"))
              }
            >
              <ArrowDownUpIcon />
              {approvalSort === "oldest" ? gt`Oldest` : gt`Newest`}
            </Button>
          ) : (
            <Menu>
              <MenuTrigger
                aria-label={gt`Time window: ${{ window: activeWindowLabel }}`}
                render={<Button size="xs" variant="ghost-muted" />}
              >
                <span>{activeWindowLabel}</span>
                <ChevronDownIcon aria-hidden className="size-3 text-muted-foreground/70" />
              </MenuTrigger>
              <MenuPopup align="end" side="bottom">
                <MenuRadioGroup
                  value={timeWindow}
                  onValueChange={(next) => setTimeWindow(next as CatchUpWindow)}
                >
                  {windowOptions.map((option) => (
                    <MenuRadioItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
          )}

          {showEnvironmentFilter ? (
            <Menu>
              <MenuTrigger
                aria-label={gt`Machine: ${{ machine: activeEnvironmentLabel }}`}
                render={<Button size="xs" variant="ghost-muted" />}
              >
                <ServerIcon aria-hidden className="size-3" />
                <span className="max-w-24 truncate">{activeEnvironmentLabel}</span>
                <ChevronDownIcon aria-hidden className="size-3 text-muted-foreground/70" />
              </MenuTrigger>
              <MenuPopup align="end" side="bottom">
                <MenuRadioGroup
                  value={environmentId}
                  onValueChange={(next) => setEnvironmentId(next as EnvironmentId | "all")}
                >
                  <MenuRadioItem value="all">{gt`All machines`}</MenuRadioItem>
                  {environmentFilterOptions.map((option) => (
                    <MenuRadioItem key={option.environmentId} value={option.environmentId}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate">{option.label}</span>
                        {option.count !== null ? (
                          <span className="ml-auto text-2xs text-muted-foreground tabular-nums">
                            {option.count}
                          </span>
                        ) : null}
                      </span>
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
          ) : null}
        </div>
      </div>

      <ScrollArea scrollFade focusRing={false} className="min-h-0 flex-1">
        {isApprovalsMode ? (
          <ApprovalQueuePanel
            environmentId={environmentId}
            sort={approvalSort}
            scopedProjectKeys={effectiveScopedProjectKeys}
            scopedProjectNames={projectNames}
            onShowAllProjects={() => setProjectScope("all")}
            onNavigate={placement === "sheet" ? closeCatchUp : undefined}
            compact={isCompact}
          />
        ) : queue.items.length === 0 ? (
          <div className={cn("py-10", isCompact ? "px-3" : "px-4")}>
            <Empty size="compact">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <InboxIcon />
                </EmptyMedia>
                <EmptyTitle>{gt`All caught up`}</EmptyTitle>
                <EmptyDescription>
                  {hasHiddenByProjectScope
                    ? singleProjectName !== null
                      ? mode === "unread"
                        ? gt`No unread completions or pending requests in ${{ project: singleProjectName }}.`
                        : mode === "attention"
                          ? gt`No threads are waiting for approval, input, or recovery in ${{ project: singleProjectName }}.`
                          : gt`No threads finished or settled in ${{ project: singleProjectName }}.`
                      : projectCount > 1
                        ? mode === "unread"
                          ? gt`${plural(
                              { count: projectCount },
                              {
                                one: part`No unread completions or pending requests in the ${{ count: projectCount }} selected project.`,
                                other: part`No unread completions or pending requests in the ${{ count: projectCount }} selected projects.`,
                              },
                            )}`
                          : mode === "attention"
                            ? gt`${plural(
                                { count: projectCount },
                                {
                                  one: part`No threads are waiting for approval, input, or recovery in the ${{ count: projectCount }} selected project.`,
                                  other: part`No threads are waiting for approval, input, or recovery in the ${{ count: projectCount }} selected projects.`,
                                },
                              )}`
                            : gt`${plural(
                                { count: projectCount },
                                {
                                  one: part`No threads finished or settled in the ${{ count: projectCount }} selected project.`,
                                  other: part`No threads finished or settled in the ${{ count: projectCount }} selected projects.`,
                                },
                              )}`
                        : gt`No matching items in the selected project scope.`
                    : mode === "unread"
                      ? gt`No unread completions or pending requests in this time window.`
                      : mode === "attention"
                        ? gt`No threads are waiting for approval, input, or recovery.`
                        : gt`No threads finished or settled in this time window.`}
                </EmptyDescription>
              </EmptyHeader>
              {hasHiddenByProjectScope ? (
                <CatchUpHiddenScopeEmptyAction
                  hiddenCount={queue.hiddenByProjectScopeCount}
                  kind="items"
                  onShowAllProjects={() => setProjectScope("all")}
                />
              ) : timeWindow !== "all" ? (
                <Button size="xs" variant="outline" onClick={() => setTimeWindow("all")}>
                  {gt`Show all time`}
                </Button>
              ) : mode === "unread" ? (
                <Button size="xs" variant="outline" onClick={() => setMode("recent")}>
                  {gt`Browse recent completions`}
                </Button>
              ) : null}
            </Empty>
          </div>
        ) : (
          <div>
            <div ref={listRef} role="list" className="divide-y divide-border/60">
              {queue.items.map((item, index) => (
                <CatchUpQueueRow
                  key={item.key}
                  item={item}
                  index={index}
                  selected={index === activeSelectedIndex}
                  expanded={expandedKeys.has(item.key)}
                  compact={isCompact}
                  showEnvironmentName={environmentIdentities.length > 1}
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
              ))}
            </div>
            {hasHiddenByProjectScope ? (
              <CatchUpHiddenScopeBar
                hiddenCount={queue.hiddenByProjectScopeCount}
                kind="items"
                compact={isCompact}
                onShowAllProjects={() => setProjectScope("all")}
                testId="catch-up-hidden-scope-bar"
              />
            ) : null}
          </div>
        )}
      </ScrollArea>

      {!isCompact || hasDismissedControls ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 border-t border-foreground/[0.07] bg-foreground/[0.025] text-2xs text-muted-foreground [&_[data-slot=kbd]]:bg-foreground/[0.08] [&_[data-slot=kbd]]:text-foreground [&_[data-slot=kbd]]:ring-0",
            isCompact ? "px-3 py-1.5" : "px-4 py-2",
          )}
        >
          {!isCompact ? (
            isApprovalsMode ? (
              <div className="flex flex-wrap items-center gap-3">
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
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <Kbd>j</Kbd>
                  <Kbd>k</Kbd>
                  <span>{gt`Navigate`}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>↵</Kbd>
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
              </div>
            )
          ) : null}

          {hasDismissedControls ? (
            <div className="flex items-center gap-1">
              <Button
                size="micro"
                variant="ghost-muted"
                onClick={() => setShowDismissed(!showDismissed)}
              >
                {showDismissed
                  ? gt`Hide dismissed`
                  : gt`Dismissed (${{ count: queue.dismissedCount }})`}
              </Button>
              {showDismissed ? (
                <Button size="micro" variant="ghost-muted" onClick={clearDismissed}>
                  {gt`Restore all`}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function CatchUpDockedRightPaneInner() {
  const gt = useGT();
  const mode = useCatchUpStore((state) => state.mode);
  const rightPaneWidth = useCatchUpStore((state) => state.rightPaneWidth);
  const setRightPaneWidth = useCatchUpStore((state) => state.setRightPaneWidth);
  const { active: panelAnimationsActive, durationMs: panelAnimationDurationMs } =
    usePanelAnimationSettings();
  const paneRef = useRef<HTMLElement>(null);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const isResizing = dragWidth !== null;
  const activeWidth = dragWidth ?? rightPaneWidth;

  const resizeDrag = useResizeDrag<HTMLDivElement>(() => {
    const startWidth = rightPaneWidth;
    const wrapper = paneRef.current?.closest<HTMLElement>('[data-slot="sidebar-wrapper"]') ?? null;
    setDragWidth(startWidth);
    return {
      width: startWidth,
      edge: "left",
      bounds: {
        min: CATCH_UP_RIGHT_PANE_MIN_WIDTH,
        max: CATCH_UP_RIGHT_PANE_MAX_WIDTH,
      },
      resize(nextWidth) {
        const rounded = Math.round(nextWidth);
        setDragWidth(rounded);
        wrapper?.style.setProperty("--catch-up-right-pane-width", `${rounded}px`);
        return rounded;
      },
      finish(finalWidth, moved) {
        if (moved) {
          setRightPaneWidth(finalWidth);
        } else {
          wrapper?.style.setProperty("--catch-up-right-pane-width", `${startWidth}px`);
        }
      },
      cleanup(committed) {
        setDragWidth(null);
        if (!committed) {
          const state = useCatchUpStore.getState();
          wrapper?.style.setProperty(
            "--catch-up-right-pane-width",
            state.open && state.dockPlacement === "right" ? `${startWidth}px` : "0px",
          );
        }
      },
    };
  });
  const { ref: handleRef, ...drag } = resizeDrag;

  return (
    <aside
      ref={paneRef}
      data-slot="catch-up-right-pane"
      aria-label={mode === "approvals" ? gt`Approvals` : gt`Catch-Up Queue`}
      className={cn(
        "relative flex h-full shrink-0 flex-col border-l border-border bg-background wco:pt-(--workspace-topbar-height)",
        !isResizing && panelAnimationsActive && "transition-[width] ease-out",
      )}
      style={{
        width: `${activeWidth}px`,
        ...(panelAnimationsActive && !isResizing
          ? { transitionDuration: `${panelAnimationDurationMs}ms` }
          : {}),
      }}
    >
      <div
        ref={handleRef}
        role="separator"
        aria-orientation="vertical"
        aria-label={gt`Resize Catch-Up pane`}
        aria-valuemin={CATCH_UP_RIGHT_PANE_MIN_WIDTH}
        aria-valuemax={CATCH_UP_RIGHT_PANE_MAX_WIDTH}
        aria-valuenow={activeWidth}
        onPointerDown={drag.onPointerDown}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
        onLostPointerCapture={drag.onLostPointerCapture}
        onDoubleClick={() => setRightPaneWidth(CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH)}
        className="absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize touch-none hover:bg-primary/20"
      />
      <CatchUpQueueSurface placement="right" />
    </aside>
  );
}

export function CatchUpDockedRightPane() {
  const open = useCatchUpStore((state) => state.open);
  const dockPlacement = useCatchUpStore((state) => state.dockPlacement);
  const isDesktop = useMediaQuery("md");

  if (!open || dockPlacement !== "right" || !isDesktop) {
    return null;
  }

  return <CatchUpDockedRightPaneInner />;
}

export function CatchUpLeftShelf() {
  const gt = useGT();
  const sidebar = useSidebar();
  const open = useCatchUpStore((state) => state.open);
  const dockPlacement = useCatchUpStore((state) => state.dockPlacement);
  const mode = useCatchUpStore((state) => state.mode);
  const isDesktop = useMediaQuery("md");
  const active = open && dockPlacement === "left" && isDesktop;
  const wasActiveRef = useRef(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens a collapsed desktop sidebar when left-docked Catch-Up becomes active so the shelf is never hidden off-screen
  useEffect(() => {
    if (active && !wasActiveRef.current && !sidebar.open) {
      sidebar.setOpen(true);
    }
    wasActiveRef.current = active;
  }, [active, sidebar]);

  if (!active) {
    return null;
  }

  return (
    <section
      data-slot="catch-up-left-shelf"
      aria-label={mode === "approvals" ? gt`Approvals` : gt`Catch-Up Queue`}
      className="flex max-h-[45dvh] min-h-0 min-w-0 flex-col border-b border-sidebar-border bg-sidebar"
    >
      <CatchUpQueueSurface placement="left" />
    </section>
  );
}

export function CatchUpSheetHost() {
  const open = useCatchUpStore((state) => state.open);
  const mode = useCatchUpStore((state) => state.mode);
  const setOpen = useCatchUpStore((state) => state.setOpen);
  const openCatchUp = useCatchUpStore((state) => state.openCatchUp);
  const closeCatchUp = useCatchUpStore((state) => state.closeCatchUp);
  const toggleCatchUp = useCatchUpStore((state) => state.toggleCatchUp);
  const isDesktop = useMediaQuery("md");
  const { durationMs: panelAnimationDurationMs } = usePanelAnimationSettings();
  const surfaceRef = useRef<HTMLDivElement>(null);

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
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeCatchUp, mode, open, openCatchUp, toggleCatchUp]);

  const sheetOpen = open && !isDesktop;

  return (
    <Sheet
      open={sheetOpen}
      onOpenChange={(nextOpen, eventDetails) => {
        if (!nextOpen && eventDetails.reason === "escape-key" && eventDetails.event.repeat) {
          return eventDetails.cancel();
        }
        setOpen(nextOpen);
      }}
    >
      <SheetPopup
        initialFocus={surfaceRef}
        transitionDurationMs={panelAnimationDurationMs}
        side="right"
        layer="modal"
        showCloseButton={false}
        className="max-w-lg wco:mt-(--workspace-topbar-height) wco:h-[calc(100%-var(--workspace-topbar-height))] wco:max-h-[calc(100%-var(--workspace-topbar-height))]"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>{mode === "approvals" ? <T>Approvals</T> : <T>Catch-Up Queue</T>}</SheetTitle>
        </SheetHeader>
        {sheetOpen ? <CatchUpQueueSurface placement="sheet" surfaceRef={surfaceRef} /> : null}
      </SheetPopup>
    </Sheet>
  );
}
