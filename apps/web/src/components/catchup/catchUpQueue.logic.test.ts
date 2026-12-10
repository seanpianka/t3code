import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentId,
  MessageId,
  OrchestrationV2ThreadProjection,
  ProjectId,
  ProviderInstanceId,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";

import {
  deriveCatchUpQueue,
  deriveThreadTabAttention,
  extractCatchUpRecap,
  formatCatchUpExcerpt,
  formatDurationCompact,
  parseMinuteTickMs,
  resolveCatchUpSidebarProjectScope,
} from "./catchUpQueue.logic";

const NOW_MS = Date.parse("2026-12-08T12:00:00.000Z");

function makeThread(
  overrides: Omit<Partial<EnvironmentThreadShell>, "id"> & { id: string },
): EnvironmentThreadShell {
  const base = {
    environmentId: "env-mac" as EnvironmentId,
    id: overrides.id as ThreadId,
    projectId: "proj-1" as ProjectId,
    title: `Thread ${overrides.id}`,
    providerInstanceId: "codex" as ProviderInstanceId,
    modelSelection: { provider: "codex", model: "gpt-6.2-sol" },
    runtimeMode: "auto",
    interactionMode: "default",
    branch: "main",
    worktreePath: null,
    lineage: { parentThreadId: null, kind: "root" },
    forkedFrom: null,
    linkOrigin: null,
    delegatedFrom: null,
    handoff: null,
    workflowRun: null,
    activeProviderThreadId: null,
    latestRun: {
      runId: `run-${overrides.id}` as RunId,
      status: "completed",
      requestedAt: "2026-12-08T11:45:00.000Z",
      startedAt: "2026-12-08T11:45:05.000Z",
      completedAt: "2026-12-08T11:50:00.000Z",
      assistantMessageId: `msg-${overrides.id}` as MessageId,
    },
    runtime: null,
    latestUserMessageAt: "2026-12-08T11:45:00.000Z",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    goal: null,
    itemCount: 4,
    visibleItemCount: 4,
    createdAt: "2026-12-08T11:00:00.000Z",
    updatedAt: "2026-12-08T11:50:00.000Z",
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    pullRequests: [],
    linkedPullRequest: null,
    branchPullRequest: null,
    lastVisitedAt: "2026-12-08T11:40:00.000Z",
    deletedAt: null,
    source: {} as EnvironmentThreadShell["source"],
  } as unknown as EnvironmentThreadShell;

  return { ...base, ...overrides, id: overrides.id as ThreadId };
}

describe("deriveCatchUpQueue", () => {
  it("surfaces unread completions, pending approvals, failures, and recently auto-settled threads", () => {
    const completed = makeThread({
      id: "t-completed",
      lastVisitedAt: "2026-12-08T11:40:00.000Z",
    });
    const settled = makeThread({
      id: "t-settled",
      settledOverride: "settled",
      settledAt: "2026-12-08T11:55:00.000Z",
      lastVisitedAt: "2026-12-08T11:40:00.000Z",
    });
    const approval = makeThread({
      id: "t-approval",
      hasPendingApprovals: true,
      updatedAt: "2026-12-08T11:58:00.000Z",
    });
    const readOld = makeThread({
      id: "t-read",
      lastVisitedAt: "2026-12-08T11:55:00.000Z",
    });
    const working = makeThread({
      id: "t-working",
      runtime: {
        status: "running",
        activeRunId: "run-t-working" as RunId,
        providerInstanceId: "codex" as ProviderInstanceId,
        providerName: "Codex",
        lastError: null,
        updatedAt: "2026-12-08T11:59:00.000Z",
      },
    });

    const queue = deriveCatchUpQueue({
      threads: [completed, settled, approval, readOld, working],
      nowMs: NOW_MS,
      view: "queue",
      timeWindow: "all",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });

    // Approval lives in the sticky Needs You zone; the feed below surfaces unread completions.
    expect(queue.items.map((item) => [item.thread.id, item.kind])).toEqual([
      ["t-settled", "settled"],
      ["t-completed", "completed"],
    ]);
    expect(queue.needsYouCount).toBe(1);
    expect(queue.unreadCount).toBe(2);
    expect(queue.unsettledCount).toBe(2);
    expect(queue.failedCount).toBe(0);
    expect(queue.recentSettledCount).toBe(1);

    // Filtering by Unsettled surfaces done-but-not-settled threads even if already read.
    const unsettledOnly = deriveCatchUpQueue({
      threads: [completed, settled, approval, readOld, working],
      nowMs: NOW_MS,
      view: "queue",
      activeFilters: ["unsettled"],
      timeWindow: "all",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });
    expect(unsettledOnly.items.map((item) => item.thread.id)).toEqual(["t-completed", "t-read"]);

    const recent = deriveCatchUpQueue({
      threads: [completed, settled, approval, readOld, working],
      nowMs: NOW_MS,
      view: "recent",
      timeWindow: "15m",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });
    expect(recent.items.map((item) => item.thread.id)).toContain("t-read");
  });

  it("respects dismiss watermarks and re-surfaces when a newer run completes", () => {
    const thread = makeThread({
      id: "t-1",
      latestRun: {
        runId: "run-1" as RunId,
        status: "completed",
        requestedAt: "2026-12-08T11:45:00.000Z",
        startedAt: "2026-12-08T11:45:00.000Z",
        completedAt: "2026-12-08T11:50:00.000Z",
        assistantMessageId: "msg-1" as MessageId,
      },
    });

    const dismissed = deriveCatchUpQueue({
      threads: [thread],
      nowMs: NOW_MS,
      view: "queue",
      timeWindow: "all",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {
        "env-mac:t-1": "2026-12-08T11:50:00.000Z",
      },
    });
    expect(dismissed.items).toHaveLength(0);
    expect(dismissed.dismissedCount).toBe(1);

    const newerRun = makeThread({
      id: "t-1",
      latestRun: {
        runId: "run-2" as RunId,
        status: "completed",
        requestedAt: "2026-12-08T11:52:00.000Z",
        startedAt: "2026-12-08T11:52:00.000Z",
        completedAt: "2026-12-08T11:56:00.000Z",
        assistantMessageId: "msg-2" as MessageId,
      },
    });

    const resurfaced = deriveCatchUpQueue({
      threads: [newerRun],
      nowMs: NOW_MS,
      view: "queue",
      timeWindow: "all",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {
        "env-mac:t-1": "2026-12-08T11:50:00.000Z",
      },
    });
    expect(resurfaced.items).toHaveLength(1);
    expect(resurfaced.dismissedCount).toBe(0);
  });

  it("filters by time window and environment", () => {
    const recentMac = makeThread({
      id: "t-recent",
      environmentId: "env-mac" as EnvironmentId,
      latestRun: {
        runId: "r1" as RunId,
        status: "completed",
        requestedAt: "2026-12-08T11:50:00.000Z",
        startedAt: "2026-12-08T11:50:00.000Z",
        completedAt: "2026-12-08T11:55:00.000Z",
        assistantMessageId: null,
      },
    });
    const oldLinux = makeThread({
      id: "t-old",
      environmentId: "env-linux" as EnvironmentId,
      latestRun: {
        runId: "r2" as RunId,
        status: "completed",
        requestedAt: "2026-12-08T09:00:00.000Z",
        startedAt: "2026-12-08T09:00:00.000Z",
        completedAt: "2026-12-08T09:10:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-08T08:00:00.000Z",
    });

    const windowFiltered = deriveCatchUpQueue({
      threads: [recentMac, oldLinux],
      nowMs: NOW_MS,
      view: "recent",
      timeWindow: "1h",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });
    expect(windowFiltered.items.map((item) => item.thread.id)).toEqual(["t-recent"]);

    const unreadIgnoresWindow = deriveCatchUpQueue({
      threads: [recentMac, oldLinux],
      nowMs: NOW_MS,
      view: "queue",
      timeWindow: "1h",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });
    expect(unreadIgnoresWindow.items.map((item) => item.thread.id)).toEqual(["t-recent", "t-old"]);

    const envFiltered = deriveCatchUpQueue({
      threads: [recentMac, oldLinux],
      nowMs: NOW_MS,
      view: "queue",
      timeWindow: "all",
      environmentId: "env-linux" as EnvironmentId,
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });
    expect(envFiltered.items.map((item) => item.thread.id)).toEqual(["t-old"]);
    expect(envFiltered.environmentOptions).toHaveLength(2);
  });

  it("orders queue feed by urgency (failed before unread) then recency and prunes zero-count filters", () => {
    const olderFailed = makeThread({
      id: "t-failed",
      latestRun: {
        runId: "r-fail" as RunId,
        status: "failed",
        requestedAt: "2026-12-08T11:00:00.000Z",
        startedAt: "2026-12-08T11:00:05.000Z",
        completedAt: "2026-12-08T11:10:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-08T10:50:00.000Z",
    });
    const newerUnread = makeThread({
      id: "t-unread",
      latestRun: {
        runId: "r-ok" as RunId,
        status: "completed",
        requestedAt: "2026-12-08T11:50:00.000Z",
        startedAt: "2026-12-08T11:50:05.000Z",
        completedAt: "2026-12-08T11:55:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-08T11:40:00.000Z",
    });

    const result = deriveCatchUpQueue({
      threads: [newerUnread, olderFailed],
      nowMs: NOW_MS,
      view: "queue",
      activeFilters: ["needs-you"],
      timeWindow: "all",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });
    expect(result.effectiveFilters).toEqual([]);
    expect(result.items.map((item) => item.thread.id)).toEqual(["t-failed", "t-unread"]);
    expect(result.failedCount).toBe(1);
    expect(result.unreadCount).toBe(1);
  });
});

describe("extractCatchUpRecap and formatters", () => {
  it("extracts the latest assistant reply and strips noisy markdown for preview", () => {
    const projection = {
      runs: [{ id: "run-2" }],
      visibleTurnItems: [
        {
          item: {
            type: "assistant_message",
            runId: "run-1",
            messageId: "m-1",
            text: "Earlier update",
          },
        },
        {
          item: {
            type: "assistant_message",
            runId: "run-2",
            messageId: "m-2",
            text: "## Summary\n\n- Fixed the [auth bug](https://example.com) in `session.ts`.\n\n```ts\nconst x = 1;\n```",
          },
        },
      ],
      runtimeRequests: [],
      providerSessions: [],
    } as unknown as OrchestrationV2ThreadProjection;

    const recap = extractCatchUpRecap(projection);
    expect(recap.assistantMessageId).toBe("m-2");
    expect(recap.excerpt).toBe("Summary Fixed the auth bug in session.ts. [code]");
    expect(recap.fullMarkdown).toContain("## Summary");
  });

  it("formats compact durations and excerpts", () => {
    expect(formatDurationCompact(500)).toBeNull();
    expect(formatDurationCompact(45_000)).toBe("45s");
    expect(formatDurationCompact(125_000)).toBe("2m 5s");
    expect(formatCatchUpExcerpt("a ".repeat(200), 40).endsWith("…")).toBe(true);
  });
});

describe("deriveThreadTabAttention", () => {
  it("reports attention for pending approvals, user input, guest requests, and usage limits", () => {
    const approval = makeThread({
      id: "t-approval",
      hasPendingApprovals: true,
      lastVisitedAt: "2026-12-08T12:00:00.000Z",
    });
    const input = makeThread({
      id: "t-input",
      hasPendingUserInput: true,
      lastVisitedAt: "2026-12-08T12:00:00.000Z",
    });
    const guestRequest = makeThread({
      id: "t-guest",
      pendingGuestMessageCount: 2,
      lastVisitedAt: "2026-12-08T12:00:00.000Z",
    });
    const limited = makeThread({
      id: "t-limited",
      runtime: {
        status: "failed",
        activeRunId: null,
        providerInstanceId: "codex" as ProviderInstanceId,
        providerName: "Codex",
        lastError: "Rate limited",
        lastErrorClass: "usage_limit",
        updatedAt: "2026-12-08T11:58:00.000Z",
      },
      lastVisitedAt: "2026-12-08T12:00:00.000Z",
    });

    expect(deriveThreadTabAttention(approval, {})).toBe("attention");
    expect(deriveThreadTabAttention(input, {})).toBe("attention");
    expect(deriveThreadTabAttention(guestRequest, {})).toBe("attention");
    expect(deriveThreadTabAttention(limited, {})).toBe("attention");
  });

  it("reports unread for unseen completions and unseen failures, and null once visited", () => {
    const unreadCompleted = makeThread({
      id: "t-unread-complete",
      lastVisitedAt: "2026-12-08T11:40:00.000Z",
    });
    const visitedCompleted = makeThread({
      id: "t-visited-complete",
      lastVisitedAt: "2026-12-08T11:55:00.000Z",
    });
    const unreadFailed = makeThread({
      id: "t-unread-failed",
      latestRun: {
        runId: "run-fail" as RunId,
        status: "failed",
        requestedAt: "2026-12-08T11:45:00.000Z",
        startedAt: "2026-12-08T11:45:05.000Z",
        completedAt: "2026-12-08T11:50:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-08T11:40:00.000Z",
    });
    const visitedFailed = makeThread({
      id: "t-visited-failed",
      latestRun: {
        runId: "run-fail-read" as RunId,
        status: "failed",
        requestedAt: "2026-12-08T11:45:00.000Z",
        startedAt: "2026-12-08T11:45:05.000Z",
        completedAt: "2026-12-08T11:50:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-08T11:55:00.000Z",
    });
    const unreadSettled = makeThread({
      id: "t-unread-settled",
      settledOverride: "settled",
      settledAt: "2026-12-08T11:55:00.000Z",
      lastVisitedAt: "2026-12-08T11:40:00.000Z",
    });
    const visitedSettled = makeThread({
      id: "t-visited-settled",
      settledOverride: "settled",
      settledAt: "2026-12-08T11:55:00.000Z",
      lastVisitedAt: "2026-12-08T11:59:00.000Z",
    });
    const interrupted = makeThread({
      id: "t-interrupted",
      latestRun: {
        runId: "run-int" as RunId,
        status: "interrupted",
        requestedAt: "2026-12-08T11:45:00.000Z",
        startedAt: "2026-12-08T11:45:05.000Z",
        completedAt: "2026-12-08T11:50:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-08T11:40:00.000Z",
    });

    expect(deriveThreadTabAttention(unreadCompleted, {})).toBe("unread");
    expect(deriveThreadTabAttention(visitedCompleted, {})).toBeNull();
    expect(deriveThreadTabAttention(unreadFailed, {})).toBe("unread");
    expect(deriveThreadTabAttention(visitedFailed, {})).toBeNull();
    expect(deriveThreadTabAttention(unreadSettled, {})).toBe("unread");
    expect(deriveThreadTabAttention(visitedSettled, {})).toBeNull();
    expect(deriveThreadTabAttention(interrupted, {})).toBeNull();
  });

  it("preserves server lastVisitedAt precedence over localVisitedAtByKey", () => {
    const serverNullOverridesLocal = makeThread({
      id: "t-server-null",
      lastVisitedAt: null,
    });
    expect(
      deriveThreadTabAttention(serverNullOverridesLocal, {
        "env-mac:t-server-null": "2026-12-08T11:59:00.000Z",
      }),
    ).toBe("unread");

    const serverTimestampOverridesLocal = makeThread({
      id: "t-server-visited",
      lastVisitedAt: "2026-12-08T11:55:00.000Z",
    });
    expect(
      deriveThreadTabAttention(serverTimestampOverridesLocal, {
        "env-mac:t-server-visited": "2026-12-08T11:00:00.000Z",
      }),
    ).toBeNull();

    const { lastVisitedAt: _omitted, ...serverUndefinedFallsBackToLocal } = makeThread({
      id: "t-local-fallback",
    });
    expect(
      deriveThreadTabAttention(serverUndefinedFallsBackToLocal, {
        "env-mac:t-local-fallback": "2026-12-08T11:55:00.000Z",
      }),
    ).toBeNull();
    expect(
      deriveThreadTabAttention(serverUndefinedFallsBackToLocal, {
        "env-mac:t-local-fallback": "2026-12-08T11:40:00.000Z",
      }),
    ).toBe("unread");
  });

  it("still reports attention and unread dots for snoozed threads", () => {
    const snoozedApproval = makeThread({
      id: "t-snoozed-approval",
      hasPendingApprovals: true,
      snoozedAt: "2026-12-08T11:50:00.000Z",
      snoozedUntil: "2026-12-09T12:00:00.000Z",
    });
    const snoozedUnread = makeThread({
      id: "t-snoozed-unread",
      lastVisitedAt: "2026-12-08T11:40:00.000Z",
      snoozedAt: "2026-12-08T11:50:00.000Z",
      snoozedUntil: "2026-12-09T12:00:00.000Z",
    });

    expect(deriveThreadTabAttention(snoozedApproval, {})).toBe("attention");
    expect(deriveThreadTabAttention(snoozedUnread, {})).toBe("unread");
  });
});

function makeProjectGroup(
  overrides: Pick<SidebarProjectSnapshot, "projectKey" | "displayName" | "memberProjectRefs"> &
    Partial<SidebarProjectSnapshot>,
): SidebarProjectSnapshot {
  return {
    id: (overrides.memberProjectRefs[0]?.projectId ?? "proj-1") as ProjectId,
    environmentId: (overrides.memberProjectRefs[0]?.environmentId ?? "env-mac") as EnvironmentId,
    title: overrides.displayName,
    cwd: `/workspace/${overrides.projectKey}`,
    isScratch: false,
    groupedProjectCount: overrides.memberProjectRefs.length,
    environmentPresence: "local-only",
    allRemoteMembersAreDesktopLocal: false,
    allRemoteMembersAreWsl: false,
    memberProjects: [],
    remoteEnvironmentLabels: [],
    pinned: false,
    archived: false,
    ...overrides,
  } as unknown as SidebarProjectSnapshot;
}

describe("resolveCatchUpSidebarProjectScope", () => {
  const singleGroup = makeProjectGroup({
    projectKey: "repo:acme/web",
    displayName: "web",
    memberProjectRefs: [
      { environmentId: "env-mac" as EnvironmentId, projectId: "proj-web" as ProjectId },
    ],
  });
  const multiMachineGroup = makeProjectGroup({
    projectKey: "repo:acme/t3code",
    displayName: "t3code",
    memberProjectRefs: [
      { environmentId: "env-mac" as EnvironmentId, projectId: "proj-mac" as ProjectId },
      { environmentId: "env-linux" as EnvironmentId, projectId: "proj-linux" as ProjectId },
    ],
  });
  const archivedGroup = makeProjectGroup({
    projectKey: "repo:acme/legacy",
    displayName: "legacy",
    archived: true,
    memberProjectRefs: [
      { environmentId: "env-mac" as EnvironmentId, projectId: "proj-legacy" as ProjectId },
    ],
  });

  it("returns null scope when sidebarProjectScopeKeys is empty", () => {
    expect(
      resolveCatchUpSidebarProjectScope({
        groups: [singleGroup, multiMachineGroup],
        sidebarProjectScopeKeys: [],
      }),
    ).toEqual({
      scopedProjectKeys: null,
      projectNames: [],
    });
  });

  it("resolves a single non-archived project group", () => {
    const resolved = resolveCatchUpSidebarProjectScope({
      groups: [singleGroup, multiMachineGroup],
      sidebarProjectScopeKeys: ["repo:acme/web"],
    });

    expect(resolved.scopedProjectKeys).toEqual(new Set(["env-mac:proj-web"]));
    expect(resolved.projectNames).toEqual(["web"]);
  });

  it("includes all memberProjectRefs for a multi-machine logical project group", () => {
    const resolved = resolveCatchUpSidebarProjectScope({
      groups: [singleGroup, multiMachineGroup],
      sidebarProjectScopeKeys: ["repo:acme/t3code"],
    });

    expect(resolved.scopedProjectKeys).toEqual(
      new Set(["env-mac:proj-mac", "env-linux:proj-linux"]),
    );
    expect(resolved.projectNames).toEqual(["t3code"]);
  });

  it("ignores archived groups and falls back to null when only archived groups match", () => {
    expect(
      resolveCatchUpSidebarProjectScope({
        groups: [singleGroup, archivedGroup],
        sidebarProjectScopeKeys: ["repo:acme/legacy"],
      }),
    ).toEqual({
      scopedProjectKeys: null,
      projectNames: [],
    });

    const mixed = resolveCatchUpSidebarProjectScope({
      groups: [singleGroup, archivedGroup],
      sidebarProjectScopeKeys: ["repo:acme/web", "repo:acme/legacy"],
    });
    expect(mixed.scopedProjectKeys).toEqual(new Set(["env-mac:proj-web"]));
    expect(mixed.projectNames).toEqual(["web"]);
  });
});

describe("deriveCatchUpQueue project scoping", () => {
  it("filters items, counts, and environmentOptions to scopedProjectKeys and counts hidden items matching active filters", () => {
    const scopedMac = makeThread({
      id: "t-scoped-mac",
      environmentId: "env-mac" as EnvironmentId,
      projectId: "proj-a" as ProjectId,
      hasPendingApprovals: true,
      updatedAt: "2026-12-08T11:58:00.000Z",
    });
    const scopedLinux = makeThread({
      id: "t-scoped-linux",
      environmentId: "env-linux" as EnvironmentId,
      projectId: "proj-a-remote" as ProjectId,
      settledOverride: "settled",
      settledAt: "2026-12-08T11:56:00.000Z",
      lastVisitedAt: "2026-12-08T11:40:00.000Z",
    });
    const scopedDismissed = makeThread({
      id: "t-scoped-dismissed",
      environmentId: "env-mac" as EnvironmentId,
      projectId: "proj-a" as ProjectId,
      latestRun: {
        runId: "r-scoped-dismissed" as RunId,
        status: "completed",
        requestedAt: "2026-12-08T11:45:00.000Z",
        startedAt: "2026-12-08T11:45:00.000Z",
        completedAt: "2026-12-08T11:50:00.000Z",
        assistantMessageId: null,
      },
    });
    const otherMacAttention = makeThread({
      id: "t-other-mac-attention",
      environmentId: "env-mac" as EnvironmentId,
      projectId: "proj-b" as ProjectId,
      hasPendingApprovals: true,
      updatedAt: "2026-12-08T11:57:00.000Z",
    });
    const otherLinuxUnread = makeThread({
      id: "t-other-linux-unread",
      environmentId: "env-linux" as EnvironmentId,
      projectId: "proj-b" as ProjectId,
      latestRun: {
        runId: "r-other-linux" as RunId,
        status: "completed",
        requestedAt: "2026-12-08T11:45:00.000Z",
        startedAt: "2026-12-08T11:45:00.000Z",
        completedAt: "2026-12-08T11:52:00.000Z",
        assistantMessageId: null,
      },
    });
    const otherOldUnread = makeThread({
      id: "t-other-old",
      environmentId: "env-mac" as EnvironmentId,
      projectId: "proj-b" as ProjectId,
      latestRun: {
        runId: "r-other-old" as RunId,
        status: "completed",
        requestedAt: "2026-12-08T08:00:00.000Z",
        startedAt: "2026-12-08T08:00:00.000Z",
        completedAt: "2026-12-08T08:10:00.000Z",
        assistantMessageId: null,
      },
      lastVisitedAt: "2026-12-08T07:00:00.000Z",
    });
    const otherDismissed = makeThread({
      id: "t-other-dismissed",
      environmentId: "env-mac" as EnvironmentId,
      projectId: "proj-b" as ProjectId,
      latestRun: {
        runId: "r-other-dismissed" as RunId,
        status: "completed",
        requestedAt: "2026-12-08T11:45:00.000Z",
        startedAt: "2026-12-08T11:45:00.000Z",
        completedAt: "2026-12-08T11:51:00.000Z",
        assistantMessageId: null,
      },
    });

    const threads = [
      scopedMac,
      scopedLinux,
      scopedDismissed,
      otherMacAttention,
      otherLinuxUnread,
      otherOldUnread,
      otherDismissed,
    ];
    const dismissedByThreadKey = {
      "env-mac:t-scoped-dismissed": "2026-12-08T11:50:00.000Z",
      "env-mac:t-other-dismissed": "2026-12-08T11:51:00.000Z",
    };
    const scopedProjectKeys = new Set(["env-mac:proj-a", "env-linux:proj-a-remote"]);

    const unreadScoped = deriveCatchUpQueue({
      threads,
      nowMs: NOW_MS,
      view: "queue",
      timeWindow: "1h",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey,
      scopedProjectKeys,
    });

    // t-scoped-mac is an approval (sticky Needs You zone); feed has t-scoped-linux
    expect(unreadScoped.items.map((item) => item.thread.id)).toEqual(["t-scoped-linux"]);
    expect(unreadScoped.needsYouCount).toBe(1);
    expect(unreadScoped.unreadCount).toBe(1);
    expect(unreadScoped.recentSettledCount).toBe(1);
    expect(unreadScoped.dismissedCount).toBe(1);
    expect(unreadScoped.environmentOptions.map((opt) => [opt.environmentId, opt.count])).toEqual([
      ["env-linux", 1],
    ]);
    // Queue ignores timeWindow: otherMacAttention + otherLinuxUnread + otherOldUnread are hidden (otherDismissed is dismissed)
    expect(unreadScoped.hiddenByProjectScopeCount).toBe(3);

    const recentMacScoped = deriveCatchUpQueue({
      threads,
      nowMs: NOW_MS,
      view: "recent",
      timeWindow: "1h",
      environmentId: "env-mac" as EnvironmentId,
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey,
      scopedProjectKeys,
    });
    expect(recentMacScoped.items.map((item) => item.thread.id)).toEqual(["t-scoped-mac"]);
    expect(recentMacScoped.hiddenByProjectScopeCount).toBe(1);

    const withDismissedScoped = deriveCatchUpQueue({
      threads,
      nowMs: NOW_MS,
      view: "queue",
      timeWindow: "1h",
      environmentId: "env-mac" as EnvironmentId,
      showDismissed: true,
      localVisitedAtByKey: {},
      dismissedByThreadKey,
      scopedProjectKeys,
    });
    expect(withDismissedScoped.items.map((item) => item.thread.id)).toEqual(["t-scoped-dismissed"]);
    // Queue ignores timeWindow: otherMacAttention + otherOldUnread + otherDismissed on env-mac
    expect(withDismissedScoped.hiddenByProjectScopeCount).toBe(3);
  });

  it("keeps global behavior and hiddenByProjectScopeCount 0 when scopedProjectKeys is omitted, null, or empty", () => {
    const t1 = makeThread({ id: "t-1", projectId: "proj-a" as ProjectId });
    const t2 = makeThread({ id: "t-2", projectId: "proj-b" as ProjectId });

    for (const scopedProjectKeys of [undefined, null, new Set<string>()]) {
      const result = deriveCatchUpQueue({
        threads: [t1, t2],
        nowMs: NOW_MS,
        view: "queue",
        timeWindow: "all",
        environmentId: "all",
        showDismissed: false,
        localVisitedAtByKey: {},
        dismissedByThreadKey: {},
        ...(scopedProjectKeys !== undefined ? { scopedProjectKeys } : {}),
      });
      expect(result.items).toHaveLength(2);
      expect(result.hiddenByProjectScopeCount).toBe(0);
    }
  });

  it("keeps approval threads with recent run starts inside Recent 1h window", () => {
    const staleUpdatedApproval = makeThread({
      id: "t-approval-recent-run",
      hasPendingApprovals: true,
      updatedAt: "2026-12-08T08:00:00.000Z",
      latestRun: {
        runId: "run-approval" as RunId,
        status: "running",
        requestedAt: "2026-12-08T11:30:00.000Z",
        startedAt: "2026-12-08T11:32:00.000Z",
        completedAt: null,
        assistantMessageId: null,
      },
      runtime: {
        status: "idle",
        activeRunId: null,
        providerInstanceId: "codex" as ProviderInstanceId,
        providerName: "Codex",
        lastError: null,
        updatedAt: "2026-12-08T08:00:00.000Z",
      },
    });
    const oldUnreadCompletion = makeThread({
      id: "t-old-unread",
      updatedAt: "2026-12-07T09:00:00.000Z",
      latestRun: {
        runId: "run-old" as RunId,
        status: "completed",
        requestedAt: "2026-12-07T08:55:00.000Z",
        startedAt: "2026-12-07T08:55:00.000Z",
        completedAt: "2026-12-07T09:00:00.000Z",
        assistantMessageId: "msg-old" as MessageId,
      },
    });

    const recent1h = deriveCatchUpQueue({
      threads: [staleUpdatedApproval, oldUnreadCompletion],
      nowMs: NOW_MS,
      view: "recent",
      timeWindow: "1h",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });
    expect(recent1h.items.map((item) => item.thread.id)).toEqual(["t-approval-recent-run"]);
  });

  it("parses zoneless UTC minuteTick snapshots as UTC rather than local time", () => {
    expect(parseMinuteTickMs("2026-12-09T19:40")).toBe(Date.UTC(2026, 11, 9, 19, 40));
    expect(parseMinuteTickMs("2026-12-09T19:40:00.000Z")).toBe(Date.UTC(2026, 11, 9, 19, 40));
  });
});
