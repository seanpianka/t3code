import type { ProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import {
  effectiveSnoozed,
  hasUnseenRunFailure,
} from "@t3tools/client-runtime/state/thread-settled";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import type {
  EnvironmentId,
  OrchestrationV2ThreadProjection,
  ThreadLinkedPullRequest,
} from "@t3tools/contracts";

import {
  resolveSidebarProjectScopeKeys,
  type SidebarProjectSnapshot,
} from "~/sidebarProjectGrouping";

export type CatchUpKind =
  | "approval"
  | "input"
  | "request"
  | "limited"
  | "failed"
  | "settled"
  | "completed";

export type CatchUpView = "queue" | "recent";

export type CatchUpFilterChip = "needs-you" | "unread" | "unsettled" | "failed";

export type CatchUpWindow = "15m" | "1h" | "4h" | "today" | "all";

export interface CatchUpItem {
  readonly key: string;
  readonly thread: EnvironmentThreadShell;
  readonly kind: CatchUpKind;
  readonly needsAttention: boolean;
  readonly isUnread: boolean;
  readonly isSettled: boolean;
  readonly isDismissed: boolean;
  readonly eventAtMs: number;
  readonly eventAtIso: string;
  readonly durationMs: number | null;
  readonly projectName: string | null;
  readonly environmentName: string | null;
  readonly pullRequest: ThreadLinkedPullRequest | null;
  readonly recapCacheKey: string;
}

export interface CatchUpEnvironmentOption {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly count: number;
}

export interface CatchUpQueueResult {
  readonly items: ReadonlyArray<CatchUpItem>;
  readonly effectiveFilters: ReadonlyArray<CatchUpFilterChip>;
  readonly needsYouCount: number;
  readonly unreadCount: number;
  readonly unsettledCount: number;
  readonly failedCount: number;
  readonly recentSettledCount: number;
  readonly dismissedCount: number;
  readonly hiddenByProjectScopeCount: number;
  readonly environmentOptions: ReadonlyArray<CatchUpEnvironmentOption>;
}

export interface ResolvedCatchUpSidebarProjectScope {
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly projectNames: readonly string[];
}

export function resolveCatchUpSidebarProjectScope(input: {
  readonly groups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly sidebarProjectScopeKeys: ReadonlyArray<string>;
  readonly settings?: ProjectGroupingSettings;
  readonly canClearMissingScope?: boolean;
}): ResolvedCatchUpSidebarProjectScope {
  if (input.sidebarProjectScopeKeys.length === 0) {
    return { scopedProjectKeys: null, projectNames: [] };
  }
  const archivedProjectKeys = new Set(
    input.groups.filter((group) => group.archived).map((group) => group.projectKey),
  );
  const resolvedKeys = new Set(
    resolveSidebarProjectScopeKeys({
      groups: input.groups,
      keys: input.sidebarProjectScopeKeys,
      ...(input.settings !== undefined ? { settings: input.settings } : {}),
      ...(input.canClearMissingScope !== undefined
        ? { canClearMissingScope: input.canClearMissingScope }
        : {}),
    }).filter((key) => !archivedProjectKeys.has(key)),
  );
  const chosenProjectGroups = input.groups.filter(
    (group) => !group.archived && resolvedKeys.has(group.projectKey),
  );
  if (chosenProjectGroups.length === 0) {
    return { scopedProjectKeys: null, projectNames: [] };
  }
  return {
    scopedProjectKeys: new Set(
      chosenProjectGroups.flatMap((group) =>
        group.memberProjectRefs.map((ref) => `${ref.environmentId}:${ref.projectId}`),
      ),
    ),
    projectNames: chosenProjectGroups.map((group) => group.displayName),
  };
}

export interface CatchUpRecap {
  readonly excerpt: string;
  readonly fullMarkdown: string | null;
  readonly errorMessage: string | null;
  readonly pendingPrompt: string | null;
  readonly assistantMessageId: string | null;
}

export interface DeriveCatchUpQueueInput {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly nowMs: number;
  readonly view: CatchUpView;
  readonly activeFilters?: ReadonlyArray<CatchUpFilterChip>;
  readonly needsYouCountOverride?: number;
  readonly timeWindow: CatchUpWindow;
  readonly environmentId: EnvironmentId | "all";
  readonly showDismissed: boolean;
  readonly localVisitedAtByKey: Readonly<Record<string, string>>;
  readonly dismissedByThreadKey: Readonly<Record<string, string>>;
  readonly scopedProjectKeys?: ReadonlySet<string> | null;
  readonly resolveProjectName?: (thread: EnvironmentThreadShell) => string | null;
  readonly resolveEnvironmentName?: (environmentId: EnvironmentId) => string | null;
}

const WINDOW_MS: Record<Exclude<CatchUpWindow, "today" | "all">, number> = {
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
};

function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

// `minuteTick` emits UTC `YYYY-MM-DDTHH:mm` without a `Z`; JS parses zoneless date-times as local time.
export function parseMinuteTickMs(minuteIso: string): number {
  const normalized = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(minuteIso) ? minuteIso : `${minuteIso}Z`;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function resolveCatchUpWindowCutoffMs(window: CatchUpWindow, nowMs: number): number | null {
  if (window === "all") return null;
  if (window === "today") {
    const startOfDay = new Date(nowMs);
    startOfDay.setHours(0, 0, 0, 0);
    return startOfDay.getTime();
  }
  return nowMs - WINDOW_MS[window];
}

function resolveEffectiveLastVisitedAt(
  thread: EnvironmentThreadShell,
  key: string,
  localVisitedAtByKey: Readonly<Record<string, string>>,
): string | null {
  if (thread.lastVisitedAt !== undefined) return thread.lastVisitedAt;
  return localVisitedAtByKey[key] ?? null;
}

function classifyThread(
  thread: EnvironmentThreadShell,
  lastVisitedAt: string | null,
): {
  readonly kind: CatchUpKind;
  readonly needsAttention: boolean;
  readonly isUnread: boolean;
  readonly isSettled: boolean;
  readonly eventAtIso: string;
  readonly eventAtMs: number;
} | null {
  const isSettled = thread.settledOverride === "settled";
  const latestRun = thread.latestRun;
  const completedAtIso = latestRun?.completedAt ?? null;
  const completedAtMs = parseIsoMs(completedAtIso);
  const settledAtMs = parseIsoMs(thread.settledAt);
  const updatedAtMs = parseIsoMs(thread.updatedAt) ?? 0;

  const runTimestampCandidates = [
    thread.latestRun?.startedAt,
    thread.latestRun?.requestedAt,
    thread.runtime?.activityStartedAt,
    thread.latestUserMessageAt,
    thread.runtime?.updatedAt,
    thread.updatedAt,
    completedAtIso,
  ];

  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    const candidates = runTimestampCandidates.filter(
      (value): value is string => typeof value === "string" && parseIsoMs(value) !== null,
    );
    const eventAtIso =
      candidates.toSorted((left, right) => (parseIsoMs(right) ?? 0) - (parseIsoMs(left) ?? 0))[0] ??
      thread.updatedAt;
    return {
      kind: "approval",
      needsAttention: true,
      isUnread: true,
      isSettled,
      eventAtIso,
      eventAtMs: parseIsoMs(eventAtIso) ?? updatedAtMs,
    };
  }

  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    const candidates = [thread.pendingUserInputAt, ...runTimestampCandidates].filter(
      (value): value is string => typeof value === "string" && parseIsoMs(value) !== null,
    );
    const eventAtIso =
      candidates.toSorted((left, right) => (parseIsoMs(right) ?? 0) - (parseIsoMs(left) ?? 0))[0] ??
      thread.updatedAt;
    return {
      kind: "input",
      needsAttention: true,
      isUnread: true,
      isSettled,
      eventAtIso,
      eventAtMs: parseIsoMs(eventAtIso) ?? updatedAtMs,
    };
  }

  if ((thread.pendingGuestMessageCount ?? 0) > 0) {
    const candidates = runTimestampCandidates.filter(
      (value): value is string => typeof value === "string" && parseIsoMs(value) !== null,
    );
    const eventAtIso =
      candidates.toSorted((left, right) => (parseIsoMs(right) ?? 0) - (parseIsoMs(left) ?? 0))[0] ??
      thread.updatedAt;
    return {
      kind: "request",
      needsAttention: true,
      isUnread: true,
      isSettled,
      eventAtIso,
      eventAtMs: parseIsoMs(eventAtIso) ?? updatedAtMs,
    };
  }

  if (thread.runtime?.status === "failed" && thread.runtime.lastErrorClass === "usage_limit") {
    const eventAtIso = thread.runtime.updatedAt ?? completedAtIso ?? thread.updatedAt;
    return {
      kind: "limited",
      needsAttention: true,
      isUnread: true,
      isSettled,
      eventAtIso,
      eventAtMs: parseIsoMs(eventAtIso) ?? updatedAtMs,
    };
  }

  const runFailed = latestRun?.status === "failed" || thread.runtime?.status === "failed";
  if (runFailed) {
    const eventAtIso = completedAtIso ?? thread.runtime?.updatedAt ?? thread.updatedAt;
    const eventAtMs = parseIsoMs(eventAtIso) ?? updatedAtMs;
    const unseen =
      latestRun?.status === "failed"
        ? hasUnseenRunFailure({ latestRun, lastVisitedAt })
        : lastVisitedAt === null || eventAtMs > (parseIsoMs(lastVisitedAt) ?? -Infinity);
    return {
      kind: "failed",
      needsAttention: unseen,
      isUnread: unseen,
      isSettled,
      eventAtIso,
      eventAtMs,
    };
  }

  if (latestRun === null || completedAtIso === null || completedAtMs === null) {
    if (!isSettled || !thread.settledAt || settledAtMs === null) return null;
    const lastVisitedMs = parseIsoMs(lastVisitedAt);
    const unseen = lastVisitedMs !== null && settledAtMs > lastVisitedMs;
    return {
      kind: "settled",
      needsAttention: false,
      isUnread: unseen,
      isSettled: true,
      eventAtIso: thread.settledAt,
      eventAtMs: settledAtMs,
    };
  }

  if (latestRun.status === "interrupted" || latestRun.status === "cancelled") {
    return null;
  }

  const unseenCompletion =
    hasUnseenCompletion({ latestRun, lastVisitedAt }) ||
    (lastVisitedAt === null && completedAtMs > 0 && !isSettled);

  if (isSettled) {
    const useSettledTimestamp = settledAtMs !== null && settledAtMs > completedAtMs;
    const eventAtIso = useSettledTimestamp ? thread.settledAt! : completedAtIso;
    const eventAtMs = useSettledTimestamp ? settledAtMs : completedAtMs;
    const lastVisitedMs = parseIsoMs(lastVisitedAt);
    const unseenSettled = unseenCompletion || (lastVisitedMs !== null && eventAtMs > lastVisitedMs);
    return {
      kind: "settled",
      needsAttention: false,
      isUnread: unseenSettled,
      isSettled: true,
      eventAtIso,
      eventAtMs,
    };
  }

  return {
    kind: "completed",
    needsAttention: false,
    isUnread: unseenCompletion,
    isSettled: false,
    eventAtIso: completedAtIso,
    eventAtMs: completedAtMs,
  };
}

export type ThreadTabAttention = "attention" | "unread" | null;

export function deriveThreadTabAttention(
  thread: EnvironmentThreadShell,
  localVisitedAtByKey: Readonly<Record<string, string>>,
): ThreadTabAttention {
  const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  const lastVisitedAt = resolveEffectiveLastVisitedAt(thread, key, localVisitedAtByKey);
  const classified = classifyThread(thread, lastVisitedAt);
  if (classified === null) return null;
  if (
    classified.kind === "approval" ||
    classified.kind === "input" ||
    classified.kind === "request" ||
    classified.kind === "limited"
  ) {
    return "attention";
  }
  if (
    (classified.kind === "failed" ||
      classified.kind === "completed" ||
      classified.kind === "settled") &&
    classified.isUnread
  ) {
    return "unread";
  }
  return null;
}

function resolveRunDurationMs(thread: EnvironmentThreadShell): number | null {
  const startMs =
    parseIsoMs(thread.latestRun?.startedAt) ?? parseIsoMs(thread.latestRun?.requestedAt);
  const endMs = parseIsoMs(thread.latestRun?.completedAt);
  if (startMs === null || endMs === null || endMs < startMs) return null;
  return endMs - startMs;
}

function isNeedsYouKind(kind: CatchUpKind): boolean {
  return kind === "approval" || kind === "input" || kind === "request";
}

function isFailedKind(kind: CatchUpKind): boolean {
  return kind === "failed" || kind === "limited";
}

function matchesFailedBucket(item: {
  readonly kind: CatchUpKind;
  readonly isSettled: boolean;
  readonly isUnread: boolean;
}): boolean {
  return isFailedKind(item.kind) && (!item.isSettled || item.isUnread);
}

function matchesUnreadBucket(item: {
  readonly kind: CatchUpKind;
  readonly isUnread: boolean;
}): boolean {
  return (item.kind === "completed" || item.kind === "settled") && item.isUnread;
}

function matchesUnsettledBucket(item: {
  readonly kind: CatchUpKind;
  readonly isSettled: boolean;
}): boolean {
  return item.kind === "completed" && !item.isSettled;
}

function feedUrgencyRank(item: { readonly kind: CatchUpKind; readonly isUnread: boolean }): number {
  if (isFailedKind(item.kind)) return 0;
  if (item.isUnread) return 1;
  return 2;
}

function matchesQueueFeed(
  item: {
    readonly kind: CatchUpKind;
    readonly isSettled: boolean;
    readonly isUnread: boolean;
  },
  effectiveFilters: ReadonlyArray<CatchUpFilterChip>,
): boolean {
  if (isNeedsYouKind(item.kind)) return false;
  if (effectiveFilters.length === 0) {
    return matchesFailedBucket(item) || matchesUnreadBucket(item);
  }
  for (const filter of effectiveFilters) {
    if (filter === "failed" && matchesFailedBucket(item)) return true;
    if (filter === "unread" && matchesUnreadBucket(item)) return true;
    if (filter === "unsettled" && matchesUnsettledBucket(item)) return true;
  }
  return false;
}

export function deriveCatchUpQueue(input: DeriveCatchUpQueueInput): CatchUpQueueResult {
  const nowIso = new Date(input.nowMs).toISOString();
  const cutoffMs =
    input.view === "recent" ? resolveCatchUpWindowCutoffMs(input.timeWindow, input.nowMs) : null;
  const activeProjectScope =
    input.scopedProjectKeys && input.scopedProjectKeys.size > 0 ? input.scopedProjectKeys : null;
  const requestedFilters = input.activeFilters ?? [];
  const candidates: CatchUpItem[] = [];
  const hiddenCandidates: Array<{
    readonly kind: CatchUpKind;
    readonly isSettled: boolean;
    readonly isUnread: boolean;
    readonly isDismissed: boolean;
    readonly eventAtMs: number;
  }> = [];
  let needsYouCount = 0;
  let unreadCount = 0;
  let unsettledCount = 0;
  let failedCount = 0;
  let recentSettledCount = 0;

  for (const thread of input.threads) {
    if (thread.deletedAt !== null || thread.archivedAt !== null) continue;
    if (isThreadWorking(thread)) continue;
    if (effectiveSnoozed(thread, { now: nowIso })) continue;

    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const lastVisitedAt = resolveEffectiveLastVisitedAt(thread, key, input.localVisitedAtByKey);
    const classified = classifyThread(thread, lastVisitedAt);
    if (classified === null) continue;

    const dismissedIso = input.dismissedByThreadKey[key];
    const dismissedMs = parseIsoMs(dismissedIso);
    const isDismissed = dismissedMs !== null && classified.eventAtMs <= dismissedMs;

    const matchesProjectScope =
      activeProjectScope === null ||
      activeProjectScope.has(`${thread.environmentId}:${thread.projectId}`);

    if (!matchesProjectScope) {
      if (
        (cutoffMs === null || classified.eventAtMs >= cutoffMs) &&
        (!isDismissed || input.showDismissed) &&
        (input.environmentId === "all" || thread.environmentId === input.environmentId)
      ) {
        hiddenCandidates.push({
          kind: classified.kind,
          isSettled: classified.isSettled,
          isUnread: classified.isUnread,
          isDismissed,
          eventAtMs: classified.eventAtMs,
        });
      }
      continue;
    }

    const matchesEnvironment =
      input.environmentId === "all" || thread.environmentId === input.environmentId;
    if (!isDismissed && matchesEnvironment) {
      if (isNeedsYouKind(classified.kind)) {
        needsYouCount += 1;
      }
      if (matchesUnreadBucket(classified)) {
        unreadCount += 1;
      }
      if (matchesUnsettledBucket(classified)) {
        unsettledCount += 1;
      }
      if (matchesFailedBucket(classified)) {
        failedCount += 1;
      }
    }
    if (
      classified.isSettled &&
      (cutoffMs === null || classified.eventAtMs >= cutoffMs) &&
      !isDismissed
    ) {
      recentSettledCount += 1;
    }

    const recapRevision =
      thread.latestRun?.runId ??
      thread.latestRun?.completedAt ??
      thread.runtime?.updatedAt ??
      thread.updatedAt;

    candidates.push({
      key,
      thread,
      kind: classified.kind,
      needsAttention: classified.needsAttention,
      isUnread: classified.isUnread,
      isSettled: classified.isSettled,
      isDismissed,
      eventAtMs: classified.eventAtMs,
      eventAtIso: classified.eventAtIso,
      durationMs: resolveRunDurationMs(thread),
      projectName: input.resolveProjectName?.(thread) ?? null,
      environmentName: input.resolveEnvironmentName?.(thread.environmentId) ?? null,
      pullRequest: thread.linkedPullRequest ?? thread.branchPullRequest ?? null,
      recapCacheKey: `${key}:${recapRevision}`,
    });
  }

  const effectiveNeedsYouCount = Math.max(needsYouCount, input.needsYouCountOverride ?? 0);
  const countByFilter: Record<CatchUpFilterChip, number> = {
    "needs-you": effectiveNeedsYouCount,
    unread: unreadCount,
    unsettled: unsettledCount,
    failed: failedCount,
  };
  const effectiveFilters =
    input.view === "queue" ? requestedFilters.filter((filter) => countByFilter[filter] > 0) : [];

  let hiddenByProjectScopeCount = 0;
  for (const hidden of hiddenCandidates) {
    if (input.view === "recent") {
      hiddenByProjectScopeCount += 1;
    } else if (
      (effectiveFilters.length === 0 &&
        (isNeedsYouKind(hidden.kind) ||
          matchesFailedBucket(hidden) ||
          matchesUnreadBucket(hidden))) ||
      (effectiveFilters.includes("needs-you") && isNeedsYouKind(hidden.kind)) ||
      matchesQueueFeed(hidden, effectiveFilters)
    ) {
      hiddenByProjectScopeCount += 1;
    }
  }

  const viewMatching = candidates.filter((item) => {
    if (input.view === "recent") {
      return cutoffMs === null || item.eventAtMs >= cutoffMs;
    }
    return matchesQueueFeed(item, effectiveFilters);
  });

  const envCounts = new Map<EnvironmentId, { label: string; count: number }>();
  let dismissedCount = 0;
  for (const item of viewMatching) {
    if (item.isDismissed) {
      dismissedCount += 1;
      if (!input.showDismissed) continue;
    }
    const existing = envCounts.get(item.thread.environmentId);
    if (existing) {
      existing.count += 1;
    } else {
      envCounts.set(item.thread.environmentId, {
        label: item.environmentName ?? item.thread.environmentId,
        count: 1,
      });
    }
  }

  const filtered = viewMatching
    .filter((item) => {
      if (!input.showDismissed && item.isDismissed) return false;
      if (input.environmentId !== "all" && item.thread.environmentId !== input.environmentId) {
        return false;
      }
      return true;
    })
    .toSorted((left, right) => {
      if (input.view === "queue") {
        const urgencyDelta = feedUrgencyRank(left) - feedUrgencyRank(right);
        if (urgencyDelta !== 0) return urgencyDelta;
      }
      return (
        right.eventAtMs - left.eventAtMs ||
        left.thread.id.localeCompare(right.thread.id) ||
        left.thread.environmentId.localeCompare(right.thread.environmentId)
      );
    });

  const environmentOptions: CatchUpEnvironmentOption[] = [...envCounts.entries()]
    .map(([environmentId, info]) => ({
      environmentId,
      label: info.label,
      count: info.count,
    }))
    .toSorted((left, right) => right.count - left.count || left.label.localeCompare(right.label));

  return {
    items: filtered,
    effectiveFilters,
    needsYouCount: effectiveNeedsYouCount,
    unreadCount,
    unsettledCount,
    failedCount,
    recentSettledCount,
    dismissedCount,
    hiddenByProjectScopeCount,
    environmentOptions,
  };
}

export function formatCatchUpExcerpt(markdown: string, maxLength = 280): string {
  const cleaned = markdown
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[>\-*+]\s+/gm, "")
    .replace(/[*_~`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length <= maxLength) return cleaned;
  const slice = cleaned.slice(0, maxLength - 1);
  const lastSpace = slice.lastIndexOf(" ");
  const boundary = lastSpace > maxLength * 0.6 ? lastSpace : maxLength - 1;
  return `${slice.slice(0, boundary).trimEnd()}…`;
}

export function extractCatchUpRecap(projection: OrchestrationV2ThreadProjection): CatchUpRecap {
  const latestRun = projection.runs.at(-1) ?? null;
  const targetRunId = latestRun?.id ?? null;

  let chosenMessage: { id: string; text: string } | null = null;
  if (targetRunId !== null) {
    for (let index = projection.visibleTurnItems.length - 1; index >= 0; index -= 1) {
      const row = projection.visibleTurnItems[index];
      if (
        row?.item.type === "assistant_message" &&
        row.item.runId === targetRunId &&
        row.item.text.trim().length > 0
      ) {
        chosenMessage = { id: row.item.messageId, text: row.item.text };
        break;
      }
    }
  }

  if (chosenMessage === null) {
    for (let index = projection.visibleTurnItems.length - 1; index >= 0; index -= 1) {
      const row = projection.visibleTurnItems[index];
      if (row?.item.type === "assistant_message" && row.item.text.trim().length > 0) {
        chosenMessage = { id: row.item.messageId, text: row.item.text };
        break;
      }
    }
  }

  let pendingPrompt: string | null = null;
  for (let index = projection.runtimeRequests.length - 1; index >= 0; index -= 1) {
    const request = projection.runtimeRequests[index];
    if (request?.status !== "pending") continue;
    const summary =
      ("prompt" in request && typeof request.prompt === "string" && request.prompt.trim()) ||
      ("title" in request && typeof request.title === "string" && request.title.trim()) ||
      ("detail" in request && typeof request.detail === "string" && request.detail.trim()) ||
      null;
    if (summary) {
      pendingPrompt = formatCatchUpExcerpt(summary, 200);
      break;
    }
  }

  const latestSessionError =
    projection.providerSessions.findLast((session) => session.lastError !== null)?.lastError ??
    null;
  const errorMessage = latestSessionError?.trim() || null;

  const fullMarkdown = chosenMessage?.text.trim() ?? null;
  const excerpt = fullMarkdown
    ? formatCatchUpExcerpt(fullMarkdown)
    : (pendingPrompt ?? errorMessage ?? "");

  return {
    excerpt,
    fullMarkdown,
    errorMessage,
    pendingPrompt,
    assistantMessageId: chosenMessage?.id ?? null,
  };
}

export function formatDurationCompact(durationMs: number | null): string | null {
  if (durationMs === null || !Number.isFinite(durationMs) || durationMs < 1_000) return null;
  const totalSeconds = Math.round(durationMs / 1_000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`;
}
