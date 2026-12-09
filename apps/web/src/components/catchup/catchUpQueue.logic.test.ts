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

import {
  deriveCatchUpQueue,
  deriveThreadTabAttention,
  extractCatchUpRecap,
  formatCatchUpExcerpt,
  formatDurationCompact,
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

    const unread = deriveCatchUpQueue({
      threads: [completed, settled, approval, readOld, working],
      nowMs: NOW_MS,
      mode: "unread",
      timeWindow: "all",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });

    expect(unread.items.map((item) => [item.thread.id, item.kind])).toEqual([
      ["t-approval", "approval"],
      ["t-settled", "settled"],
      ["t-completed", "completed"],
    ]);
    expect(unread.unreadCount).toBe(3);
    expect(unread.attentionCount).toBe(1);
    expect(unread.recentSettledCount).toBe(1);

    const recent = deriveCatchUpQueue({
      threads: [completed, settled, approval, readOld, working],
      nowMs: NOW_MS,
      mode: "recent",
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
      mode: "unread",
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
      mode: "unread",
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
      mode: "unread",
      timeWindow: "1h",
      environmentId: "all",
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });
    expect(windowFiltered.items.map((item) => item.thread.id)).toEqual(["t-recent"]);

    const envFiltered = deriveCatchUpQueue({
      threads: [recentMac, oldLinux],
      nowMs: NOW_MS,
      mode: "unread",
      timeWindow: "all",
      environmentId: "env-linux" as EnvironmentId,
      showDismissed: false,
      localVisitedAtByKey: {},
      dismissedByThreadKey: {},
    });
    expect(envFiltered.items.map((item) => item.thread.id)).toEqual(["t-old"]);
    expect(envFiltered.environmentOptions).toHaveLength(2);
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
