import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { part, plural, T, useGT } from "gt-react";
import {
  ArrowDownUpIcon,
  CheckCheckIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  FolderIcon,
  GitBranchIcon,
  HistoryIcon,
  InboxIcon,
  ListTreeIcon,
  MailIcon,
  MailOpenIcon,
  Maximize2Icon,
  MessageCircleQuestionIcon,
  PanelLeftIcon,
  PanelRightIcon,
  Rows2Icon,
  ServerIcon,
  ShieldQuestionIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type UIEvent,
} from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { ProjectFavicon, type ProjectFaviconProject } from "~/components/ProjectFavicon";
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
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { ScrollArea } from "~/components/ui/scroll-area";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "~/components/ui/sheet";
import { useSidebar } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { toastManager } from "~/components/ui/toast";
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
import { NeedsYouEntryList, shouldOpenCatchUpRowFromClick } from "./ApprovalQueuePanel";
import { CatchUpHiddenScopeBar, CatchUpHiddenScopeEmptyAction } from "./CatchUpHiddenScopeNotice";
import { buildNeedsYouQueue, type ApprovalQueueSort } from "./approvalQueue.logic";
import { allPendingApprovalsAtom, allPendingUserInputsAtom } from "./approvalQueueAtoms";
import {
  deriveCatchUpQueue,
  formatDurationCompact,
  parseMinuteTickMs,
  resolveCatchUpSidebarProjectScope,
  type CatchUpFilterChip,
  type CatchUpItem,
  type CatchUpKind,
  type CatchUpWindow,
} from "./catchUpQueue.logic";
import { useCatchUpRecap } from "./catchUpRecaps";
import {
  CATCH_UP_LEFT_SHELF_DEFAULT_HEIGHT_PERCENT,
  CATCH_UP_LEFT_SHELF_MAX_HEIGHT_PERCENT,
  CATCH_UP_LEFT_SHELF_MIN_HEIGHT_PERCENT,
  CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH,
  CATCH_UP_RIGHT_PANE_MAX_WIDTH,
  CATCH_UP_RIGHT_PANE_MIN_WIDTH,
  clampCatchUpLeftShelfHeightPercent,
  useCatchUpStore,
  type CatchUpSectionId,
} from "./catchUpStore";

const MAX_AUTO_RECAP_ITEMS = 20;
const SCROLL_TO_TOP_THRESHOLD_PX = 160;

function kindPresentation(
  kind: CatchUpKind,
  isUnread: boolean,
): {
  readonly icon: typeof CircleCheckIcon;
  readonly iconClassName: string;
  readonly textClassName: string;
  readonly borderClassName: string | undefined;
} {
  switch (kind) {
    case "approval":
      return {
        icon: ShieldQuestionIcon,
        iconClassName: "text-warning-foreground",
        textClassName: "text-warning-foreground font-medium",
        borderClassName: "border-l-2 border-l-warning",
      };
    case "input":
      return {
        icon: MessageCircleQuestionIcon,
        iconClassName: "text-info-foreground",
        textClassName: "text-info-foreground font-medium",
        borderClassName: "border-l-2 border-l-info",
      };
    case "request":
      return {
        icon: MessageCircleQuestionIcon,
        iconClassName: "text-guest-foreground",
        textClassName: "text-guest-foreground font-medium",
        borderClassName: "border-l-2 border-l-guest",
      };
    case "limited":
      return {
        icon: ClockIcon,
        iconClassName: "text-warning-foreground",
        textClassName: "text-warning-foreground font-medium",
        borderClassName: "border-l-2 border-l-warning",
      };
    case "failed":
      return {
        icon: CircleAlertIcon,
        iconClassName: "text-error-foreground",
        textClassName: "text-error-foreground font-medium",
        borderClassName: "border-l-2 border-l-destructive",
      };
    case "settled":
      return {
        icon: CheckCheckIcon,
        iconClassName: "text-muted-foreground",
        textClassName: "rounded bg-muted/60 px-1.5 py-0.5 font-medium text-muted-foreground",
        borderClassName: undefined,
      };
    case "completed":
      return isUnread
        ? {
            icon: CircleCheckIcon,
            iconClassName: "text-success-foreground",
            textClassName: "text-success-foreground font-medium",
            borderClassName: "border-l-2 border-l-success",
          }
        : {
            icon: CircleCheckIcon,
            iconClassName: "text-success-foreground/70",
            textClassName: "text-success-foreground/80 font-medium",
            borderClassName: "border-l-2 border-l-success/40",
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
  project,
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
  project: ProjectFaviconProject | null;
}) {
  const gt = useGT();
  const recapState = useCatchUpRecap(item, index < MAX_AUTO_RECAP_ITEMS || expanded);
  const {
    icon: StatusIcon,
    iconClassName,
    textClassName,
    borderClassName,
  } = kindPresentation(item.kind, item.isUnread);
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
      onClick={(event) => {
        if (shouldOpenCatchUpRowFromClick(event)) {
          onOpen();
        }
      }}
      className={cn(
        "group/catchup-row relative cursor-pointer transition-colors",
        compact ? "px-3 py-2.5" : "px-4 py-3",
        borderClassName,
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
              <span className="size-1.5 shrink-0 rounded-full bg-success" aria-label={gt`Unread`} />
            ) : null}
            <span className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground tabular-nums">
              <RelativeTime timestamp={item.eventAtIso} />
            </span>
            <div className="flex shrink-0 items-center">
              {!item.needsAttention ? (
                <span
                  className={cn(
                    "inline-flex transition-opacity",
                    item.isUnread || selected
                      ? "opacity-100"
                      : "opacity-0 group-focus-within/catchup-row:opacity-100 group-hover/catchup-row:opacity-100",
                  )}
                >
                  <SharedTooltipTrigger
                    render={
                      <Button
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={item.isUnread ? gt`Mark as read` : gt`Mark as unread`}
                        onClick={onToggleRead}
                      />
                    }
                    label={item.isUnread ? gt`Mark as read (m)` : gt`Mark as unread (m)`}
                  >
                    {item.isUnread ? <MailOpenIcon /> : <MailIcon />}
                  </SharedTooltipTrigger>
                </span>
              ) : null}
              {!item.needsAttention ? (
                <span aria-hidden className="mx-1 h-3.5 w-px shrink-0 bg-border/70" />
              ) : null}
              <span
                className={cn(
                  "inline-flex transition-opacity",
                  selected
                    ? "opacity-100"
                    : "opacity-65 group-focus-within/catchup-row:opacity-100 group-hover/catchup-row:opacity-100",
                )}
              >
                <SharedTooltipTrigger
                  render={
                    <Button
                      size="icon-xs"
                      variant="ghost-muted"
                      aria-label={item.isSettled ? gt`Un-settle thread` : gt`Settle thread`}
                      onClick={onToggleSettle}
                    />
                  }
                  label={item.isSettled ? gt`Un-settle thread (e)` : gt`Settle thread (e)`}
                >
                  {item.isSettled ? <Undo2Icon /> : <CheckIcon />}
                </SharedTooltipTrigger>
              </span>
            </div>
          </div>

          <div className="mt-0.5 flex min-h-5 items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
              <span className={textClassName}>{statusLabel}</span>
              {project ? (
                <span className="inline-flex max-w-36 items-center gap-1 truncate">
                  <ProjectFavicon project={project} className="size-3 shrink-0" />
                  <span className="truncate">{item.projectName ?? project.title}</span>
                </span>
              ) : item.projectName ? (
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

            {hasExpandableMarkdown ? (
              <div
                className={cn(
                  "flex shrink-0 items-center transition-opacity",
                  selected || expanded
                    ? "opacity-100"
                    : "opacity-0 group-focus-within/catchup-row:opacity-100 group-hover/catchup-row:opacity-100",
                )}
              >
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
              </div>
            ) : null}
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
                        cwd={project?.workspaceRoot}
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
    view,
    activeFilters,
    collapsedSections,
    timeWindow,
    environmentId,
    dockPlacement,
    leftShelfMode,
    closeCatchUp,
    setView,
    toggleRecentView,
    toggleFilter,
    toggleSectionCollapsed,
    setTimeWindow,
    setEnvironmentId,
    setProjectScope,
    toggleDockPlacement,
    toggleLeftShelfMode,
  } = useCatchUpStore();

  const { projectScope, hasSidebarProjectFilter, effectiveScopedProjectKeys, projectNames } =
    useCatchUpProjectScope();
  const singleProjectName = projectNames.length === 1 ? projectNames[0]! : null;
  const projectCount = projectNames.length;

  const threads = useAtomValue(environmentThreadShells.navigationThreadShellsAtom);
  const allThreads = useAtomValue(environmentThreadShells.threadShellsAtom);
  const rawApprovals = useAtomValue(allPendingApprovalsAtom);
  const rawUserInputs = useAtomValue(allPendingUserInputsAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const environmentIdentities = useAtomValue(environmentSummaries.identitiesAtom);
  const localVisitedAtByKey = useUiStateStore((state) => state.threadLastVisitedAtById);
  const acknowledgeThreadVisited = useAcknowledgeThreadWoke();
  const { markThreadUnread, settleThread, unsettleThread } = useThreadActions();
  const nowMinute = useNowMinute();
  const nowMs = parseMinuteTickMs(nowMinute);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [approvalSort, setApprovalSort] = useState<ApprovalQueueSort>("oldest");
  const [showScrollToTop, setShowScrollToTop] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const setScrollContainerNode = (node: HTMLDivElement | null) => {
    scrollContainerRef.current = node;
    if (!node) {
      setShowScrollToTop((current) => (current ? false : current));
    }
  };

  const handleQueueScroll = (event: UIEvent<HTMLDivElement>) => {
    const nextShow = event.currentTarget.scrollTop > SCROLL_TO_TOP_THRESHOLD_PX;
    setShowScrollToTop((current) => (current === nextShow ? current : nextShow));
  };

  const scrollToTop = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({
      top: 0,
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
    if (prefersReducedMotion) {
      setShowScrollToTop(false);
    }
  };

  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project] as const),
  );
  const environmentNameById = new Map(
    environmentIdentities.map((identity) => [identity.environmentId, identity.label] as const),
  );

  const needsYouQueue = buildNeedsYouQueue({
    rawApprovals,
    rawUserInputs,
    allThreads,
    environmentId,
    sort: approvalSort,
    scopedProjectKeys: effectiveScopedProjectKeys,
    resolveProjectName: (thread) =>
      projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.title ?? null,
    resolveEnvironmentName: (envId) => environmentNameById.get(envId) ?? null,
  });

  const queue = deriveCatchUpQueue({
    threads,
    nowMs,
    view,
    activeFilters,
    needsYouCountOverride: needsYouQueue.entries.length,
    timeWindow,
    environmentId,
    showDismissed: false,
    localVisitedAtByKey,
    dismissedByThreadKey: {},
    scopedProjectKeys: effectiveScopedProjectKeys,
    resolveProjectName: (thread) =>
      projectByKey.get(`${thread.environmentId}:${thread.projectId}`)?.title ?? null,
    resolveEnvironmentName: (envId) => environmentNameById.get(envId) ?? null,
  });

  const isRecentView = view === "recent";
  const isCompact = placement === "left";
  const effectiveFilters = queue.effectiveFilters;
  const needsYouCount = needsYouQueue.entries.length;
  const showNeedsYouSections =
    !isRecentView && (effectiveFilters.length === 0 || effectiveFilters.includes("needs-you"));
  const showApprovalsSection = showNeedsYouSections && needsYouQueue.approvalEntries.length > 0;
  const showInputSection = showNeedsYouSections && needsYouQueue.inputEntries.length > 0;
  const showNeedsYouZone = showApprovalsSection || showInputSection;
  const showFeedBelow =
    isRecentView ||
    effectiveFilters.length === 0 ||
    effectiveFilters.some((filter) => filter !== "needs-you");
  const showFeedSection = !isRecentView && showFeedBelow && queue.items.length > 0;
  const onlyNeedsYouVisible = showNeedsYouZone && (!showFeedBelow || queue.items.length === 0);

  const visibleSections: CatchUpSectionId[] = [];
  if (showApprovalsSection) visibleSections.push("approvals");
  if (showInputSection) visibleSections.push("input");
  if (showFeedSection) visibleSections.push("feed");

  const sectionStickyClass = (section: CatchUpSectionId): string => {
    const index = visibleSections.indexOf(section);
    const fromBottom = visibleSections.length - 1 - index;
    const topClass = index <= 0 ? "top-0" : index === 1 ? "top-8" : "top-16";
    const bottomClass =
      index <= 0
        ? undefined
        : fromBottom <= 0
          ? "bottom-0"
          : fromBottom === 1
            ? "bottom-8"
            : "bottom-16";
    const zClass = index <= 0 ? "z-30" : index === 1 ? "z-20" : "z-10";
    return cn(
      "sticky flex h-8 shrink-0 items-center justify-between gap-2 border-y border-border/60",
      index > 0 && "-mt-px",
      isCompact ? "bg-sidebar px-3" : "bg-background px-4",
      topClass,
      bottomClass,
      zClass,
    );
  };

  const feedSectionLabel = (() => {
    const feedFilters = effectiveFilters.filter((filter) => filter !== "needs-you");
    if (feedFilters.length === 1) {
      if (feedFilters[0] === "failed") return gt`Failed`;
      if (feedFilters[0] === "unsettled") return gt`Unsettled`;
      if (feedFilters[0] === "unread") return gt`Unread`;
    }
    const hasFailedInFeed = queue.items.some(
      (item) => item.kind === "failed" || item.kind === "limited",
    );
    const hasUnreadInFeed = queue.items.some(
      (item) => (item.kind === "completed" || item.kind === "settled") && item.isUnread,
    );
    if (hasFailedInFeed && !hasUnreadInFeed) return gt`Failed`;
    if (hasFailedInFeed && hasUnreadInFeed) return gt`Failed & Unread`;
    return gt`Unread`;
  })();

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

  const markableUnreadItems = showFeedBelow
    ? queue.items.filter(
        (item) =>
          item.isUnread &&
          !item.needsAttention &&
          item.kind !== "failed" &&
          item.kind !== "limited",
      )
    : [];

  const markItemsRead = (items: ReadonlyArray<CatchUpItem>) => {
    if (items.length === 0) return;
    const visitedAt = new Date().toISOString();
    const refs = items.map((item) => scopeThreadRef(item.thread.environmentId, item.thread.id));
    for (const ref of refs) {
      acknowledgeThreadVisited(ref, visitedAt);
    }
    const toastId = toastManager.add({
      type: "info",
      title: gt`${plural(
        { count: refs.length },
        {
          one: part`Marked ${{ count: refs.length }} thread read`,
          other: part`Marked ${{ count: refs.length }} threads read`,
        },
      )}`,
      data: { hideCopyButton: true },
      actionProps: {
        children: gt`Undo`,
        onClick: () => {
          toastManager.close(toastId);
          for (const ref of refs) {
            markThreadUnread(ref);
          }
        },
      },
    });
  };

  const markReadAgePresets: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly items: ReadonlyArray<CatchUpItem>;
  }> = [
    {
      id: "1h",
      label: gt`Older than 1 hour`,
      items: markableUnreadItems.filter((item) => item.eventAtMs <= nowMs - 60 * 60_000),
    },
    {
      id: "4h",
      label: gt`Older than 4 hours`,
      items: markableUnreadItems.filter((item) => item.eventAtMs <= nowMs - 4 * 60 * 60_000),
    },
    {
      id: "24h",
      label: gt`Older than 24 hours`,
      items: markableUnreadItems.filter((item) => item.eventAtMs <= nowMs - 24 * 60 * 60_000),
    },
    {
      id: "7d",
      label: gt`Older than 7 days`,
      items: markableUnreadItems.filter((item) => item.eventAtMs <= nowMs - 7 * 24 * 60 * 60_000),
    },
  ];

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
    if (!showFeedBelow || queue.items.length === 0) return;

    if (event.key === "ArrowDown" || event.key === "j") {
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
    }
  };

  const markableUnreadCount = markableUnreadItems.length;
  const mergedEnvironmentCounts = new Map<EnvironmentId, { label: string; count: number }>();
  for (const option of queue.environmentOptions) {
    mergedEnvironmentCounts.set(option.environmentId, {
      label: option.label,
      count: option.count,
    });
  }
  if (!isRecentView) {
    for (const option of needsYouQueue.environmentOptions) {
      const existing = mergedEnvironmentCounts.get(option.environmentId);
      if (existing) {
        existing.count += option.count;
      } else {
        mergedEnvironmentCounts.set(option.environmentId, {
          label: option.label,
          count: option.count,
        });
      }
    }
  }
  const environmentFilterOptions = [...mergedEnvironmentCounts.entries()]
    .map(([envId, info]) => ({
      environmentId: envId,
      label: info.label,
      count: info.count,
    }))
    .toSorted((left, right) => right.count - left.count || left.label.localeCompare(right.label));
  const showEnvironmentFilter =
    environmentIdentities.length > 1 &&
    (environmentFilterOptions.length > 1 || environmentId !== "all");
  const isMac = isMacPlatform(navigator.platform);
  const shortcutLabel = isMac ? "⌘⇧U" : "Ctrl+Shift+U";
  const needsYouShortcutLabel = isMac ? "⌘⇧Y" : "Ctrl+Shift+Y";

  const filterChips: ReadonlyArray<{
    readonly id: CatchUpFilterChip;
    readonly label: string;
    readonly count: number;
  }> = [
    { id: "needs-you", label: gt`Needs you`, count: needsYouCount },
    { id: "unread", label: gt`Unread`, count: queue.unreadCount },
    { id: "unsettled", label: gt`Unsettled`, count: queue.unsettledCount },
    { id: "failed", label: gt`Failed`, count: queue.failedCount },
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

  const activeEnvironmentLabel =
    environmentId === "all"
      ? gt`All machines`
      : (environmentNameById.get(environmentId) ?? environmentId);

  const headerCount = isRecentView
    ? queue.items.length
    : needsYouCount + queue.failedCount + queue.unreadCount;
  const dockToggleLabel = dockPlacement === "right" ? gt`Dock in left sidebar` : gt`Dock on right`;
  const totalHiddenByProjectScope = isRecentView
    ? queue.hiddenByProjectScopeCount
    : Math.max(queue.hiddenByProjectScopeCount, needsYouQueue.hiddenByProjectScopeCount);
  const hasHiddenByProjectScope =
    effectiveScopedProjectKeys !== null && totalHiddenByProjectScope > 0;
  const isQueueCompletelyEmpty = !showNeedsYouZone && queue.items.length === 0;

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
            {isRecentView ? gt`Recent` : gt`Catch-Up`}
          </span>
          {headerCount > 0 ? (
            <span
              className={cn(
                "text-xs tabular-nums",
                !isRecentView && needsYouQueue.approvalCount > 0
                  ? "font-medium text-warning-foreground"
                  : !isRecentView && needsYouQueue.inputCount + needsYouQueue.requestCount > 0
                    ? "font-medium text-info-foreground"
                    : "text-muted-foreground",
              )}
            >
              {headerCount}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {markableUnreadCount > 0 ? (
            <Menu>
              <MenuTrigger
                data-testid="catch-up-mark-read-trigger"
                aria-label={gt`Mark all read`}
                render={<Button size="xs" variant="ghost-muted" />}
              >
                <CheckCheckIcon aria-hidden />
                {!isCompact ? <span>{gt`Mark all read`}</span> : null}
                <ChevronDownIcon aria-hidden className="size-3 text-muted-foreground/70" />
              </MenuTrigger>
              <MenuPopup align="end" side="bottom">
                <MenuItem
                  data-testid="catch-up-mark-read-all"
                  onClick={() => markItemsRead(markableUnreadItems)}
                >
                  <span className="flex w-full items-center justify-between gap-4">
                    <span>{gt`Mark all visible read`}</span>
                    <span className="text-2xs text-muted-foreground tabular-nums">
                      {markableUnreadCount}
                    </span>
                  </span>
                </MenuItem>
                <MenuSeparator />
                {markReadAgePresets.map((preset) => (
                  <MenuItem
                    key={preset.id}
                    data-testid={`catch-up-mark-read-${preset.id}`}
                    disabled={preset.items.length === 0}
                    onClick={() => markItemsRead(preset.items)}
                  >
                    <span className="flex w-full items-center justify-between gap-4">
                      <span>{preset.label}</span>
                      <span className="text-2xs text-muted-foreground tabular-nums">
                        {preset.items.length}
                      </span>
                    </span>
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant={isRecentView ? "secondary" : "ghost-muted"}
                data-testid="catch-up-recent-toggle"
                aria-pressed={isRecentView}
                aria-label={isRecentView ? gt`Back to Catch-Up queue` : gt`Recent history`}
                onClick={toggleRecentView}
              />
            }
            label={isRecentView ? gt`Back to queue` : gt`Recent history`}
          >
            <HistoryIcon />
          </SharedTooltipTrigger>
          {placement === "left" ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  data-testid="catch-up-left-mode-toggle"
                  aria-pressed={leftShelfMode === "full"}
                  aria-label={
                    leftShelfMode === "full"
                      ? gt`Show threads split`
                      : gt`Focus Catch-Up (hide threads)`
                  }
                  onClick={toggleLeftShelfMode}
                />
              }
              label={
                leftShelfMode === "full"
                  ? gt`Show threads split`
                  : gt`Focus Catch-Up (hide threads)`
              }
            >
              {leftShelfMode === "full" ? <Rows2Icon /> : <Maximize2Icon />}
            </SharedTooltipTrigger>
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
        {isRecentView ? (
          <div className="flex items-center gap-1">
            <Menu>
              <MenuTrigger
                aria-label={gt`Time window: ${{ window: activeWindowLabel }}`}
                render={<Button size="xs" variant="ghost-muted" />}
              >
                <span>{activeWindowLabel}</span>
                <ChevronDownIcon aria-hidden className="size-3 text-muted-foreground/70" />
              </MenuTrigger>
              <MenuPopup align="start" side="bottom">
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
          </div>
        ) : (
          <div
            role="group"
            aria-label={gt`Filter catch-up queue`}
            className="flex min-w-0 flex-wrap items-center gap-1"
          >
            {filterChips.map((chip) => {
              const isEmpty = chip.count === 0;
              const isSelected = !isEmpty && effectiveFilters.includes(chip.id);
              const showApprovalDot = chip.id === "needs-you" && needsYouQueue.approvalCount > 0;
              const showInputDot = chip.id === "needs-you" && needsYouQueue.inputCount > 0;
              const showRequestDot = chip.id === "needs-you" && needsYouQueue.requestCount > 0;

              return (
                <button
                  key={chip.id}
                  type="button"
                  disabled={isEmpty}
                  aria-pressed={isSelected}
                  data-testid={`catch-up-chip-${chip.id}`}
                  onClick={() => {
                    if (isEmpty) return;
                    toggleFilter(chip.id);
                  }}
                  className={cn(
                    "inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-2xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    isEmpty
                      ? "cursor-not-allowed border-border/40 bg-transparent text-muted-foreground/50 opacity-55"
                      : isSelected
                        ? "cursor-pointer border-border bg-accent text-foreground shadow-2xs"
                        : "cursor-pointer border-border/70 bg-muted/30 text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  )}
                >
                  {chip.id === "needs-you" ? (
                    <span aria-hidden className="inline-flex items-center gap-0.5">
                      {showApprovalDot ? (
                        <span className="size-1.5 rounded-full bg-warning" />
                      ) : null}
                      {showInputDot ? <span className="size-1.5 rounded-full bg-info" /> : null}
                      {showRequestDot ? <span className="size-1.5 rounded-full bg-guest" /> : null}
                      {!showApprovalDot && !showInputDot && !showRequestDot ? (
                        <span className="size-1.5 rounded-full bg-muted-foreground/40" />
                      ) : null}
                    </span>
                  ) : (
                    <span
                      aria-hidden
                      className={cn(
                        "size-1.5 rounded-full",
                        isEmpty
                          ? "bg-muted-foreground/40"
                          : chip.id === "unread"
                            ? "bg-success"
                            : chip.id === "unsettled"
                              ? "bg-success/55"
                              : "bg-destructive",
                      )}
                    />
                  )}
                  <span>{chip.label}</span>
                  <span
                    className={cn(
                      "tabular-nums",
                      isEmpty
                        ? "opacity-60"
                        : chip.id === "needs-you" && showApprovalDot
                          ? "text-warning-foreground"
                          : chip.id === "needs-you" && showInputDot
                            ? "text-info-foreground"
                            : chip.id === "needs-you" && showRequestDot
                              ? "text-guest-foreground"
                              : chip.id === "unread"
                                ? "text-success-foreground"
                                : chip.id === "unsettled"
                                  ? "text-success-foreground/80"
                                  : chip.id === "failed"
                                    ? "text-error-foreground"
                                    : "opacity-75",
                    )}
                  >
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {hasSidebarProjectFilter && projectCount > 0 ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="xs"
                  variant={projectScope === "follow-sidebar" ? "secondary" : "ghost-muted"}
                  data-testid="catch-up-project-scope-trigger"
                  aria-pressed={projectScope === "follow-sidebar"}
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
                  onClick={() =>
                    setProjectScope(projectScope === "follow-sidebar" ? "all" : "follow-sidebar")
                  }
                />
              }
              label={
                projectScope === "follow-sidebar"
                  ? gt`Show all projects`
                  : singleProjectName !== null
                    ? gt`Filter to ${{ project: singleProjectName }}`
                    : gt`Filter to ${plural(
                        { count: projectCount },
                        {
                          one: part`${{ count: projectCount }} project`,
                          other: part`${{ count: projectCount }} projects`,
                        },
                      )}`
              }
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
            </SharedTooltipTrigger>
          ) : null}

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
                        <span className="ml-auto text-2xs text-muted-foreground tabular-nums">
                          {option.count}
                        </span>
                      </span>
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
          ) : null}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {isQueueCompletelyEmpty ? (
          <ScrollArea scrollFade focusRing={false} className="min-h-0 flex-1">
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
                        ? isRecentView
                          ? gt`No threads finished or settled in ${{ project: singleProjectName }}.`
                          : gt`No unread completions or pending requests in ${{ project: singleProjectName }}.`
                        : projectCount > 1
                          ? isRecentView
                            ? gt`${plural(
                                { count: projectCount },
                                {
                                  one: part`No threads finished or settled in the ${{ count: projectCount }} selected project.`,
                                  other: part`No threads finished or settled in the ${{ count: projectCount }} selected projects.`,
                                },
                              )}`
                            : gt`${plural(
                                { count: projectCount },
                                {
                                  one: part`No unread completions or pending requests in the ${{ count: projectCount }} selected project.`,
                                  other: part`No unread completions or pending requests in the ${{ count: projectCount }} selected projects.`,
                                },
                              )}`
                          : gt`No matching items in the selected project scope.`
                      : isRecentView
                        ? gt`No threads finished or settled in this time window.`
                        : gt`No pending requests, failures, or unread completions.`}
                  </EmptyDescription>
                </EmptyHeader>
                {hasHiddenByProjectScope ? (
                  <CatchUpHiddenScopeEmptyAction
                    hiddenCount={totalHiddenByProjectScope}
                    kind="items"
                    onShowAllProjects={() => setProjectScope("all")}
                  />
                ) : isRecentView && timeWindow !== "all" ? (
                  <Button size="xs" variant="outline" onClick={() => setTimeWindow("all")}>
                    {gt`Show all time`}
                  </Button>
                ) : !isRecentView ? (
                  <Button size="xs" variant="outline" onClick={() => setView("recent")}>
                    {gt`Browse recent completions`}
                  </Button>
                ) : null}
              </Empty>
            </div>
          </ScrollArea>
        ) : (
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              ref={setScrollContainerNode}
              data-slot="catch-up-scroll-container"
              onScroll={handleQueueScroll}
              className="min-h-0 flex-1 overflow-y-auto"
            >
              {isRecentView ? (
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
                      project={
                        projectByKey.get(`${item.thread.environmentId}:${item.thread.projectId}`) ??
                        null
                      }
                    />
                  ))}
                </div>
              ) : (
                <>
                  {showApprovalsSection ? (
                    <>
                      <div
                        data-slot="catch-up-section-header-approvals"
                        className={sectionStickyClass("approvals")}
                      >
                        <button
                          type="button"
                          data-testid="catch-up-section-toggle-approvals"
                          aria-expanded={!collapsedSections.approvals}
                          onClick={() => toggleSectionCollapsed("approvals")}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-2xs font-medium text-foreground"
                        >
                          {collapsedSections.approvals ? (
                            <ChevronRightIcon
                              aria-hidden
                              className="size-3 shrink-0 text-muted-foreground"
                            />
                          ) : (
                            <ChevronDownIcon
                              aria-hidden
                              className="size-3 shrink-0 text-muted-foreground"
                            />
                          )}
                          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning" />
                          <span className="truncate text-warning-foreground">{gt`Approvals`}</span>
                          <span className="text-warning-foreground/80 tabular-nums">
                            {needsYouQueue.approvalEntries.length}
                          </span>
                        </button>
                        {!collapsedSections.approvals ? (
                          <Button
                            size="micro"
                            variant="ghost-muted"
                            onClick={() =>
                              setApprovalSort((current) =>
                                current === "oldest" ? "newest" : "oldest",
                              )
                            }
                          >
                            <ArrowDownUpIcon />
                            {approvalSort === "oldest" ? gt`Oldest` : gt`Newest`}
                          </Button>
                        ) : null}
                      </div>
                      {!collapsedSections.approvals ? (
                        <div data-slot="catch-up-section-approvals">
                          <NeedsYouEntryList
                            entries={needsYouQueue.approvalEntries}
                            onNavigate={placement === "sheet" ? closeCatchUp : undefined}
                            compact={isCompact}
                          />
                        </div>
                      ) : null}
                    </>
                  ) : null}

                  {showInputSection ? (
                    <>
                      <div
                        data-slot="catch-up-section-header-input"
                        className={sectionStickyClass("input")}
                      >
                        <button
                          type="button"
                          data-testid="catch-up-section-toggle-input"
                          aria-expanded={!collapsedSections.input}
                          onClick={() => toggleSectionCollapsed("input")}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-2xs font-medium text-foreground"
                        >
                          {collapsedSections.input ? (
                            <ChevronRightIcon
                              aria-hidden
                              className="size-3 shrink-0 text-muted-foreground"
                            />
                          ) : (
                            <ChevronDownIcon
                              aria-hidden
                              className="size-3 shrink-0 text-muted-foreground"
                            />
                          )}
                          {needsYouQueue.inputCount > 0 ? (
                            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-info" />
                          ) : null}
                          {needsYouQueue.requestCount > 0 ? (
                            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-guest" />
                          ) : null}
                          <span
                            className={cn(
                              "truncate",
                              needsYouQueue.inputCount > 0
                                ? "text-info-foreground"
                                : "text-guest-foreground",
                            )}
                          >
                            {needsYouQueue.inputCount > 0 ? gt`Needs input` : gt`Guest requests`}
                          </span>
                          <span
                            className={cn(
                              "tabular-nums",
                              needsYouQueue.inputCount > 0
                                ? "text-info-foreground/80"
                                : "text-guest-foreground/80",
                            )}
                          >
                            {needsYouQueue.inputEntries.length}
                          </span>
                        </button>
                        {!collapsedSections.input && !showApprovalsSection ? (
                          <Button
                            size="micro"
                            variant="ghost-muted"
                            onClick={() =>
                              setApprovalSort((current) =>
                                current === "oldest" ? "newest" : "oldest",
                              )
                            }
                          >
                            <ArrowDownUpIcon />
                            {approvalSort === "oldest" ? gt`Oldest` : gt`Newest`}
                          </Button>
                        ) : null}
                      </div>
                      {!collapsedSections.input ? (
                        <div data-slot="catch-up-section-input">
                          <NeedsYouEntryList
                            entries={needsYouQueue.inputEntries}
                            onNavigate={placement === "sheet" ? closeCatchUp : undefined}
                            compact={isCompact}
                          />
                        </div>
                      ) : null}
                    </>
                  ) : null}

                  {showFeedSection ? (
                    <>
                      <div
                        data-slot="catch-up-section-header-feed"
                        className={sectionStickyClass("feed")}
                      >
                        <button
                          type="button"
                          data-testid="catch-up-section-toggle-feed"
                          aria-expanded={!collapsedSections.feed}
                          onClick={() => toggleSectionCollapsed("feed")}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-2xs font-medium text-foreground"
                        >
                          {collapsedSections.feed ? (
                            <ChevronRightIcon
                              aria-hidden
                              className="size-3 shrink-0 text-muted-foreground"
                            />
                          ) : (
                            <ChevronDownIcon
                              aria-hidden
                              className="size-3 shrink-0 text-muted-foreground"
                            />
                          )}
                          <span
                            aria-hidden
                            className={cn(
                              "size-1.5 shrink-0 rounded-full",
                              effectiveFilters.length === 1 && effectiveFilters[0] === "failed"
                                ? "bg-destructive"
                                : effectiveFilters.length === 1 &&
                                    effectiveFilters[0] === "unsettled"
                                  ? "bg-success/55"
                                  : "bg-success",
                            )}
                          />
                          <span className="truncate text-foreground/85">{feedSectionLabel}</span>
                          <span className="text-muted-foreground tabular-nums">
                            {queue.items.length}
                          </span>
                        </button>
                      </div>
                      {!collapsedSections.feed ? (
                        <div
                          ref={listRef}
                          role="list"
                          data-slot="catch-up-section-feed"
                          className="divide-y divide-border/60"
                        >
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
                              project={
                                projectByKey.get(
                                  `${item.thread.environmentId}:${item.thread.projectId}`,
                                ) ?? null
                              }
                            />
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </>
              )}
            </div>
            {showScrollToTop ? (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 z-40 flex justify-center">
                <span className="pointer-events-auto">
                  <Button
                    data-testid="catch-up-scroll-to-top"
                    size="xs"
                    variant="glass"
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={scrollToTop}
                  >
                    <ChevronUpIcon />
                    {gt`Scroll to top`}
                  </Button>
                </span>
              </div>
            ) : null}
          </div>
        )}

        {!isQueueCompletelyEmpty && hasHiddenByProjectScope ? (
          <CatchUpHiddenScopeBar
            hiddenCount={totalHiddenByProjectScope}
            kind="items"
            compact={isCompact}
            onShowAllProjects={() => setProjectScope("all")}
            testId="catch-up-hidden-scope-bar"
          />
        ) : null}
      </div>

      {!isCompact ? (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2 text-2xs text-muted-foreground">
          {onlyNeedsYouVisible ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{gt`Approve or answer inline across all machines`}</span>
              <span className="inline-flex items-center gap-1">
                <Kbd>{needsYouShortcutLabel}</Kbd>
                <span>{gt`Needs you`}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>{shortcutLabel}</Kbd>
                <span>{gt`Catch-Up`}</span>
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
                <Kbd>m</Kbd>
                <span>{gt`Read`}</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Kbd>e</Kbd>
                <span>{gt`Settle`}</span>
              </span>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function CatchUpDockedRightPaneInner() {
  const gt = useGT();
  const view = useCatchUpStore((state) => state.view);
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
        document.documentElement.style.setProperty("--catch-up-right-pane-width", `${rounded}px`);
        return rounded;
      },
      finish(finalWidth, moved) {
        if (moved) {
          setRightPaneWidth(finalWidth);
        } else {
          wrapper?.style.setProperty("--catch-up-right-pane-width", `${startWidth}px`);
          document.documentElement.style.setProperty(
            "--catch-up-right-pane-width",
            `${startWidth}px`,
          );
        }
      },
      cleanup(committed) {
        setDragWidth(null);
        if (!committed) {
          const state = useCatchUpStore.getState();
          const resetWidth =
            state.open && state.dockPlacement === "right" ? `${startWidth}px` : "0px";
          wrapper?.style.setProperty("--catch-up-right-pane-width", resetWidth);
          document.documentElement.style.setProperty("--catch-up-right-pane-width", resetWidth);
        }
      },
    };
  });
  const { ref: handleRef, ...drag } = resizeDrag;

  return (
    <aside
      ref={paneRef}
      data-slot="catch-up-right-pane"
      aria-label={view === "recent" ? gt`Recent history` : gt`Catch-Up Queue`}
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

export function useCatchUpLeftFocusActive(): boolean {
  const open = useCatchUpStore((state) => state.open);
  const dockPlacement = useCatchUpStore((state) => state.dockPlacement);
  const leftShelfMode = useCatchUpStore((state) => state.leftShelfMode);
  const isDesktop = useMediaQuery("md");
  return open && dockPlacement === "left" && leftShelfMode === "full" && isDesktop;
}

export function CatchUpLeftShelf({
  containerRef,
  forceHidden = false,
}: {
  containerRef?: RefObject<HTMLDivElement | null> | undefined;
  forceHidden?: boolean | undefined;
} = {}) {
  const gt = useGT();
  const sidebar = useSidebar();
  const open = useCatchUpStore((state) => state.open);
  const dockPlacement = useCatchUpStore((state) => state.dockPlacement);
  const leftShelfMode = useCatchUpStore((state) => state.leftShelfMode);
  const leftShelfHeightPercent = useCatchUpStore((state) => state.leftShelfHeightPercent);
  const setLeftShelfMode = useCatchUpStore((state) => state.setLeftShelfMode);
  const setLeftShelfHeightPercent = useCatchUpStore((state) => state.setLeftShelfHeightPercent);
  const view = useCatchUpStore((state) => state.view);
  const isDesktop = useMediaQuery("md");
  const active = open && dockPlacement === "left" && isDesktop && !forceHidden;
  const wasActiveRef = useRef(false);
  const shelfRef = useRef<HTMLElement>(null);
  const [dragHeightPercent, setDragHeightPercent] = useState<number | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    containerTop: number;
    containerHeight: number;
    latestPercent: number;
    moved: boolean;
  } | null>(null);

  const activeHeightPercent = dragHeightPercent ?? leftShelfHeightPercent;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens a collapsed desktop sidebar when left-docked Catch-Up becomes active so the shelf is never hidden off-screen
  useEffect(() => {
    if (active && !wasActiveRef.current && !sidebar.open) {
      sidebar.setOpen(true);
    }
    wasActiveRef.current = active;
  }, [active, sidebar]);

  const bindSplitHandleRef = (node: HTMLDivElement | null) => {
    if (!node) return;
    return () => {
      if (dragRef.current) {
        dragRef.current = null;
        document.body.style.removeProperty("cursor");
        document.body.style.removeProperty("user-select");
      }
    };
  };

  const finishSplitDrag = (target: HTMLDivElement, commit: boolean) => {
    const activeDrag = dragRef.current;
    if (!activeDrag) return;
    dragRef.current = null;
    try {
      if (target.hasPointerCapture(activeDrag.pointerId)) {
        target.releasePointerCapture(activeDrag.pointerId);
      }
    } catch {}
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
    setDragHeightPercent(null);
    if (commit && activeDrag.moved) {
      setLeftShelfHeightPercent(activeDrag.latestPercent);
    }
  };

  const handleSplitPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragRef.current) return;
    const container = containerRef?.current ?? shelfRef.current?.parentElement ?? null;
    const rect = container?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      containerTop: rect.top,
      containerHeight: rect.height,
      latestPercent: leftShelfHeightPercent,
      moved: false,
    };
    setDragHeightPercent(leftShelfHeightPercent);
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
  };

  const handleSplitPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const activeDrag = dragRef.current;
    if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
    event.preventDefault();
    if (Math.abs(event.clientY - activeDrag.startY) > 2) {
      activeDrag.moved = true;
    }
    const rawPercent =
      ((event.clientY - activeDrag.containerTop) / activeDrag.containerHeight) * 100;
    const clamped = clampCatchUpLeftShelfHeightPercent(rawPercent);
    activeDrag.latestPercent = clamped;
    setDragHeightPercent(clamped);
  };

  const handleSplitPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
    event.preventDefault();
    finishSplitDrag(event.currentTarget, true);
  };

  const handleSplitPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
    finishSplitDrag(event.currentTarget, false);
  };

  const handleSplitKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setLeftShelfHeightPercent(leftShelfHeightPercent - 5);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setLeftShelfHeightPercent(leftShelfHeightPercent + 5);
    } else if (event.key === "Home") {
      event.preventDefault();
      setLeftShelfHeightPercent(CATCH_UP_LEFT_SHELF_MIN_HEIGHT_PERCENT);
    } else if (event.key === "End") {
      event.preventDefault();
      setLeftShelfHeightPercent(CATCH_UP_LEFT_SHELF_MAX_HEIGHT_PERCENT);
    }
  };

  if (!active) {
    return null;
  }

  if (leftShelfMode === "full") {
    return (
      <section
        ref={shelfRef}
        data-slot="catch-up-left-shelf"
        data-left-shelf-mode="full"
        aria-label={view === "recent" ? gt`Recent history` : gt`Catch-Up Queue`}
        className="flex min-h-0 min-w-0 flex-1 flex-col bg-sidebar"
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <CatchUpQueueSurface placement="left" />
        </div>
        <button
          type="button"
          data-testid="catch-up-show-threads-bar"
          onClick={() => setLeftShelfMode("split")}
          className="flex h-8 shrink-0 cursor-pointer items-center justify-between gap-2 border-t border-sidebar-border bg-sidebar px-3 text-xs font-medium text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <ListTreeIcon aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{gt`Threads`}</span>
          </span>
          <ChevronUpIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </section>
    );
  }

  return (
    <>
      <section
        ref={shelfRef}
        data-slot="catch-up-left-shelf"
        data-left-shelf-mode="split"
        aria-label={view === "recent" ? gt`Recent history` : gt`Catch-Up Queue`}
        className="flex min-h-0 min-w-0 shrink-0 flex-col bg-sidebar"
        style={{ height: `${activeHeightPercent}%` }}
      >
        <CatchUpQueueSurface placement="left" />
      </section>
      <div
        ref={bindSplitHandleRef}
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label={gt`Resize Catch-Up and threads split`}
        aria-valuemin={CATCH_UP_LEFT_SHELF_MIN_HEIGHT_PERCENT}
        aria-valuemax={CATCH_UP_LEFT_SHELF_MAX_HEIGHT_PERCENT}
        aria-valuenow={activeHeightPercent}
        data-testid="catch-up-left-split-handle"
        onPointerDown={handleSplitPointerDown}
        onPointerMove={handleSplitPointerMove}
        onPointerUp={handleSplitPointerUp}
        onPointerCancel={handleSplitPointerCancel}
        onLostPointerCapture={handleSplitPointerCancel}
        onDoubleClick={() => setLeftShelfHeightPercent(CATCH_UP_LEFT_SHELF_DEFAULT_HEIGHT_PERCENT)}
        onKeyDown={handleSplitKeyDown}
        className="group/split-handle relative flex h-2 shrink-0 cursor-row-resize touch-none items-center justify-center bg-sidebar focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span
          aria-hidden
          className="pointer-events-none h-px w-full bg-sidebar-border transition-colors group-hover/split-handle:bg-primary/50"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute h-1 w-8 rounded-full bg-muted-foreground/30 transition-colors group-hover/split-handle:bg-primary/70"
        />
      </div>
    </>
  );
}

export function CatchUpSheetHost() {
  const open = useCatchUpStore((state) => state.open);
  const view = useCatchUpStore((state) => state.view);
  const activeFilters = useCatchUpStore((state) => state.activeFilters);
  const setOpen = useCatchUpStore((state) => state.setOpen);
  const openCatchUp = useCatchUpStore((state) => state.openCatchUp);
  const closeCatchUp = useCatchUpStore((state) => state.closeCatchUp);
  const toggleCatchUp = useCatchUpStore((state) => state.toggleCatchUp);
  const isDesktop = useMediaQuery("md");
  const { durationMs: panelAnimationDurationMs } = usePanelAnimationSettings();
  const surfaceRef = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register global Mod+Shift+U (Catch-Up) and Mod+Shift+Y (Needs you) shortcuts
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
          const isOnlyNeedsYou =
            view === "queue" && activeFilters.length === 1 && activeFilters[0] === "needs-you";
          if (open && isOnlyNeedsYou) {
            closeCatchUp();
          } else {
            openCatchUp({ view: "queue", filters: ["needs-you"] });
          }
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeFilters, closeCatchUp, open, openCatchUp, toggleCatchUp, view]);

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
          <SheetTitle>
            {view === "recent" ? <T>Recent history</T> : <T>Catch-Up Queue</T>}
          </SheetTitle>
        </SheetHeader>
        {sheetOpen ? <CatchUpQueueSurface placement="sheet" surfaceRef={surfaceRef} /> : null}
      </SheetPopup>
    </Sheet>
  );
}
