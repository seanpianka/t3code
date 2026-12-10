import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ThreadPendingApproval } from "@t3tools/client-runtime/state/thread-requests";
import type {
  EnvironmentId,
  OrchestrationV2ThreadProjection,
  ProjectId,
  ProviderInstanceId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildApprovalQueue,
  buildNeedsYouQueue,
  extractApprovalEnrichment,
  selectThreadsWithPendingApprovals,
} from "./approvalQueue.logic";

function makeThread(
  overrides: Omit<Partial<EnvironmentThreadShell>, "id"> & { id: string },
): EnvironmentThreadShell {
  const base = {
    environmentId: "env-mac" as EnvironmentId,
    id: overrides.id as ThreadId,
    projectId: "proj-1" as ProjectId,
    title: `Thread ${overrides.id}`,
    providerInstanceId: "claudeAgent" as ProviderInstanceId,
    modelSelection: { provider: "claudeAgent", model: "claude-fable-5-2" },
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
    latestRun: null,
    runtime: null,
    latestUserMessageAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    goal: null,
    itemCount: 2,
    visibleItemCount: 2,
    createdAt: "2026-12-08T12:00:00.000Z",
    updatedAt: "2026-12-08T12:05:00.000Z",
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
    lastVisitedAt: null,
    deletedAt: null,
    source: {} as EnvironmentThreadShell["source"],
  } as unknown as EnvironmentThreadShell;

  return { ...base, ...overrides, id: overrides.id as ThreadId };
}

function makeApproval(
  overrides: Omit<Partial<ThreadPendingApproval>, "requestId"> & { requestId: string },
): ThreadPendingApproval {
  return {
    requestKind: "command",
    createdAt: "2026-12-08T12:01:00.000Z",
    detail: "cat docs/user/custom-frontends.md",
    responseCapability: "live",
    ...overrides,
    requestId: overrides.requestId as RuntimeRequestId,
  };
}

describe("approvalQueue.logic", () => {
  it("selects only active, non-archived threads with pending approvals", () => {
    const pending = makeThread({ id: "t-1", hasPendingApprovals: true });
    const archived = makeThread({
      id: "t-2",
      hasPendingApprovals: true,
      archivedAt: "2026-12-08T12:02:00.000Z",
    });
    const idle = makeThread({ id: "t-3", hasPendingApprovals: false });

    expect(selectThreadsWithPendingApprovals([pending, archived, idle]).map((t) => t.id)).toEqual([
      "t-1",
    ]);
  });

  it("orders oldest-first (FIFO) by default and resolves subagent parent metadata", () => {
    const parent = makeThread({ id: "t-parent", title: "Custom Frontend Exploration" });
    const child = makeThread({
      id: "t-child",
      title: "Fable · Design",
      hasPendingApprovals: true,
      lineage: {
        parentThreadId: "t-parent" as ThreadId,
        rootThreadId: "t-parent" as ThreadId,
        relationshipToParent: "subagent",
      },
    });
    const other = makeThread({
      id: "t-other",
      environmentId: "env-linux" as EnvironmentId,
      hasPendingApprovals: true,
    });

    const olderApproval = makeApproval({
      requestId: "req-1",
      createdAt: "2026-12-08T12:01:00.000Z",
    });
    const newerApproval = makeApproval({
      requestId: "req-2",
      createdAt: "2026-12-08T12:04:00.000Z",
    });

    const result = buildApprovalQueue({
      rawApprovals: [
        { thread: child, approval: newerApproval },
        { thread: other, approval: olderApproval },
      ],
      allThreads: [parent, child, other],
      environmentId: "all",
      sort: "oldest",
      resolveEnvironmentName: (envId) => (envId === "env-mac" ? "Mac Studio" : "Linux Box"),
    });

    expect(result.totalCount).toBe(2);
    expect(result.entries.map((entry) => entry.approval.requestId)).toEqual(["req-1", "req-2"]);
    expect(result.entries[1]?.isSubagent).toBe(true);
    expect(result.entries[1]?.parentTitle).toBe("Custom Frontend Exploration");
    expect(result.environmentOptions).toHaveLength(2);
  });

  it("supports newest-first sorting and environment filtering", () => {
    const t1 = makeThread({
      id: "t-1",
      environmentId: "env-mac" as EnvironmentId,
      hasPendingApprovals: true,
    });
    const t2 = makeThread({
      id: "t-2",
      environmentId: "env-linux" as EnvironmentId,
      hasPendingApprovals: true,
    });

    const result = buildApprovalQueue({
      rawApprovals: [
        {
          thread: t1,
          approval: makeApproval({ requestId: "req-1", createdAt: "2026-12-08T12:01:00.000Z" }),
        },
        {
          thread: t2,
          approval: makeApproval({ requestId: "req-2", createdAt: "2026-12-08T12:05:00.000Z" }),
        },
      ],
      allThreads: [t1, t2],
      environmentId: "env-mac" as EnvironmentId,
      sort: "newest",
    });

    expect(result.totalCount).toBe(2);
    expect(result.entries.map((entry) => entry.approval.requestId)).toEqual(["req-1"]);
  });

  it("filters entries and environmentOptions by scopedProjectKeys, keeps totalCount global, and computes hiddenByProjectScopeCount", () => {
    const scopedMac = makeThread({
      id: "t-scoped-mac",
      environmentId: "env-mac" as EnvironmentId,
      projectId: "proj-a" as ProjectId,
      hasPendingApprovals: true,
    });
    const scopedLinux = makeThread({
      id: "t-scoped-linux",
      environmentId: "env-linux" as EnvironmentId,
      projectId: "proj-a-remote" as ProjectId,
      hasPendingApprovals: true,
    });
    const otherMac = makeThread({
      id: "t-other-mac",
      environmentId: "env-mac" as EnvironmentId,
      projectId: "proj-b" as ProjectId,
      hasPendingApprovals: true,
    });
    const otherLinux = makeThread({
      id: "t-other-linux",
      environmentId: "env-linux" as EnvironmentId,
      projectId: "proj-b" as ProjectId,
      hasPendingApprovals: true,
    });
    const archivedOther = makeThread({
      id: "t-archived-other",
      environmentId: "env-mac" as EnvironmentId,
      projectId: "proj-b" as ProjectId,
      hasPendingApprovals: true,
      archivedAt: "2026-12-08T12:00:00.000Z",
    });

    const rawApprovals = [
      {
        thread: scopedMac,
        approval: makeApproval({
          requestId: "req-scoped-mac",
          createdAt: "2026-12-08T12:01:00.000Z",
        }),
      },
      {
        thread: scopedLinux,
        approval: makeApproval({
          requestId: "req-scoped-linux",
          createdAt: "2026-12-08T12:02:00.000Z",
        }),
      },
      {
        thread: otherMac,
        approval: makeApproval({
          requestId: "req-other-mac",
          createdAt: "2026-12-08T12:03:00.000Z",
        }),
      },
      {
        thread: otherLinux,
        approval: makeApproval({
          requestId: "req-other-linux",
          createdAt: "2026-12-08T12:04:00.000Z",
        }),
      },
      {
        thread: archivedOther,
        approval: makeApproval({
          requestId: "req-archived",
          createdAt: "2026-12-08T12:05:00.000Z",
        }),
      },
    ];
    const allThreads = [scopedMac, scopedLinux, otherMac, otherLinux, archivedOther];
    const scopedProjectKeys = new Set(["env-mac:proj-a", "env-linux:proj-a-remote"]);

    const allEnvs = buildApprovalQueue({
      rawApprovals,
      allThreads,
      environmentId: "all",
      sort: "oldest",
      scopedProjectKeys,
    });
    expect(allEnvs.entries.map((entry) => entry.approval.requestId)).toEqual([
      "req-scoped-mac",
      "req-scoped-linux",
    ]);
    expect(allEnvs.totalCount).toBe(4);
    expect(allEnvs.hiddenByProjectScopeCount).toBe(2);
    expect(allEnvs.environmentOptions.map((opt) => [opt.environmentId, opt.count])).toEqual([
      ["env-linux", 1],
      ["env-mac", 1],
    ]);

    const macOnly = buildApprovalQueue({
      rawApprovals,
      allThreads,
      environmentId: "env-mac" as EnvironmentId,
      sort: "oldest",
      scopedProjectKeys,
    });
    expect(macOnly.entries.map((entry) => entry.approval.requestId)).toEqual(["req-scoped-mac"]);
    expect(macOnly.totalCount).toBe(4);
    expect(macOnly.hiddenByProjectScopeCount).toBe(1);
    expect(macOnly.environmentOptions.map((opt) => [opt.environmentId, opt.count])).toEqual([
      ["env-linux", 1],
      ["env-mac", 1],
    ]);
  });

  it("sets hiddenByProjectScopeCount to 0 when scopedProjectKeys is omitted, null, or empty", () => {
    const t1 = makeThread({
      id: "t-1",
      projectId: "proj-a" as ProjectId,
      hasPendingApprovals: true,
    });
    const t2 = makeThread({
      id: "t-2",
      projectId: "proj-b" as ProjectId,
      hasPendingApprovals: true,
    });
    const rawApprovals = [
      { thread: t1, approval: makeApproval({ requestId: "req-1" }) },
      { thread: t2, approval: makeApproval({ requestId: "req-2" }) },
    ];

    for (const scopedProjectKeys of [undefined, null, new Set<string>()]) {
      const result = buildApprovalQueue({
        rawApprovals,
        allThreads: [t1, t2],
        environmentId: "all",
        sort: "oldest",
        ...(scopedProjectKeys !== undefined ? { scopedProjectKeys } : {}),
      });
      expect(result.entries).toHaveLength(2);
      expect(result.totalCount).toBe(2);
      expect(result.hiddenByProjectScopeCount).toBe(0);
    }
  });

  it("extracts sibling file-change paths, diff preview, and fallback assistant reason for generic file-change approvals", () => {
    const approval = makeApproval({
      requestId: "req-fc-1",
      requestKind: "file-change",
      detail: "Changed files",
    });
    const projection = {
      runs: [{ id: "run-1" }],
      runtimeRequests: [
        {
          id: "req-fc-1",
          kind: "file-change",
          status: "pending",
          nativeRequestRef: { driver: "antigravity", nativeId: "tool-call-42", strength: "weak" },
        },
      ],
      turnItems: [
        {
          type: "file_change",
          runId: "run-1",
          status: "waiting",
          nativeItemRef: { driver: "antigravity", nativeId: "tool-call-42", strength: "weak" },
          fileName: "src/sim/flight_recorder.py",
          additions: 14,
          deletions: 3,
          diffStr: "@@ -1,3 +1,5 @@\n-old()\n+new()",
        },
        {
          type: "approval_request",
          runId: "run-1",
          requestId: "req-fc-1",
          requestKind: "file-change",
          prompt: "Changed files",
          nativeItemRef: { driver: "antigravity", nativeId: "tool-call-42", strength: "weak" },
        },
      ],
      visibleTurnItems: [
        {
          item: {
            type: "assistant_message",
            runId: "run-1",
            text: "Updating the flight recorder to persist camera pose per frame before running the eval.",
          },
        },
      ],
    } as unknown as OrchestrationV2ThreadProjection;

    const enrichment = extractApprovalEnrichment(projection, approval);
    expect(enrichment).not.toBeNull();
    expect(enrichment?.files).toEqual([
      { path: "src/sim/flight_recorder.py", additions: 14, deletions: 3 },
    ]);
    expect(enrichment?.diffPreview).toContain("+new()");
    expect(enrichment?.fallbackReason).toContain("Updating the flight recorder");
  });

  it("separates Approvals strictly before Needs input in buildNeedsYouQueue", () => {
    const olderInputThread = makeThread({
      id: "t-input",
      hasPendingUserInput: true,
      pendingUserInputAt: "2026-12-08T11:00:00.000Z",
    });
    const newerApprovalThread = makeThread({
      id: "t-approval",
      hasPendingApprovals: true,
      updatedAt: "2026-12-08T11:55:00.000Z",
    });
    const result = buildNeedsYouQueue({
      rawApprovals: [
        {
          thread: newerApprovalThread,
          approval: makeApproval({
            requestId: "req-app",
            createdAt: "2026-12-08T11:55:00.000Z",
          }),
        },
      ],
      rawUserInputs: [
        {
          thread: olderInputThread,
          userInput: {
            requestId: "req-inp" as RuntimeRequestId,
            createdAt: "2026-12-08T11:00:00.000Z",
            questions: [],
            responseCapability: "live",
            dismissible: false,
          },
        },
      ],
      allThreads: [olderInputThread, newerApprovalThread],
      environmentId: "all",
      sort: "oldest",
    });

    expect(result.approvalEntries.map((entry) => entry.thread.id)).toEqual(["t-approval"]);
    expect(result.inputEntries.map((entry) => entry.thread.id)).toEqual(["t-input"]);
    expect(result.entries.map((entry) => entry.thread.id)).toEqual(["t-approval", "t-input"]);
  });
});
