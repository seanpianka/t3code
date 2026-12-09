import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ThreadPendingApproval } from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";

export interface ApprovalQueueEntry {
  readonly id: string;
  readonly threadKey: string;
  readonly thread: EnvironmentThreadShell;
  readonly threadRef: ScopedThreadRef;
  readonly approval: ThreadPendingApproval;
  readonly createdAtMs: number;
  readonly isSubagent: boolean;
  readonly parentThreadRef: ScopedThreadRef | null;
  readonly parentTitle: string | null;
  readonly projectName: string | null;
  readonly environmentName: string | null;
}

export type ApprovalQueueSort = "oldest" | "newest";

export interface RawThreadApproval {
  readonly thread: EnvironmentThreadShell;
  readonly approval: ThreadPendingApproval;
}

export interface BuildApprovalQueueInput {
  readonly rawApprovals: ReadonlyArray<RawThreadApproval>;
  readonly allThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly environmentId: EnvironmentId | "all";
  readonly sort: ApprovalQueueSort;
  readonly scopedProjectKeys?: ReadonlySet<string> | null;
  readonly resolveProjectName?: (thread: EnvironmentThreadShell) => string | null;
  readonly resolveEnvironmentName?: (environmentId: EnvironmentId) => string | null;
}

export interface ApprovalQueueEnvironmentOption {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly count: number;
}

export interface ApprovalQueueResult {
  readonly entries: ReadonlyArray<ApprovalQueueEntry>;
  readonly totalCount: number;
  readonly scopedCount: number;
  readonly hiddenByProjectScopeCount: number;
  readonly environmentOptions: ReadonlyArray<ApprovalQueueEnvironmentOption>;
}

function parseIsoMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function selectThreadsWithPendingApprovals(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<EnvironmentThreadShell> {
  return threads.filter(
    (thread) =>
      thread.deletedAt === null &&
      thread.archivedAt === null &&
      thread.hasPendingApprovals === true,
  );
}

export function buildApprovalQueue(input: BuildApprovalQueueInput): ApprovalQueueResult {
  const threadByKey = new Map(
    input.allThreads.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      thread,
    ]),
  );
  const activeProjectScope =
    input.scopedProjectKeys && input.scopedProjectKeys.size > 0 ? input.scopedProjectKeys : null;

  const scopedEntries: ApprovalQueueEntry[] = [];
  const envCounts = new Map<EnvironmentId, { label: string; count: number }>();
  let totalCount = 0;
  let hiddenByProjectScopeCount = 0;

  for (const { thread, approval } of input.rawApprovals) {
    if (thread.deletedAt !== null || thread.archivedAt !== null) continue;
    totalCount += 1;

    const matchesProjectScope =
      activeProjectScope === null ||
      activeProjectScope.has(`${thread.environmentId}:${thread.projectId}`);
    if (!matchesProjectScope) {
      if (input.environmentId === "all" || thread.environmentId === input.environmentId) {
        hiddenByProjectScopeCount += 1;
      }
      continue;
    }

    const threadRef = scopeThreadRef(thread.environmentId, thread.id);
    const key = scopedThreadKey(threadRef);
    const parentRef: ScopedThreadRef | null = thread.delegatedFrom
      ? scopeThreadRef(thread.delegatedFrom.environmentId, thread.delegatedFrom.threadId)
      : thread.lineage.parentThreadId !== null
        ? scopeThreadRef(thread.environmentId, thread.lineage.parentThreadId)
        : null;
    const parentThread =
      parentRef !== null ? (threadByKey.get(scopedThreadKey(parentRef)) ?? null) : null;
    const environmentName = input.resolveEnvironmentName?.(thread.environmentId) ?? null;

    const existingEnv = envCounts.get(thread.environmentId);
    if (existingEnv) {
      existingEnv.count += 1;
    } else {
      envCounts.set(thread.environmentId, {
        label: environmentName ?? thread.environmentId,
        count: 1,
      });
    }

    scopedEntries.push({
      id: `${key}:${approval.requestId}`,
      threadKey: key,
      thread,
      threadRef,
      approval,
      createdAtMs: parseIsoMs(approval.createdAt) || parseIsoMs(thread.updatedAt),
      isSubagent: parentRef !== null,
      parentThreadRef: parentRef,
      parentTitle: parentThread?.title ?? null,
      projectName: input.resolveProjectName?.(thread) ?? null,
      environmentName,
    });
  }

  const filtered = scopedEntries
    .filter(
      (entry) =>
        input.environmentId === "all" || entry.thread.environmentId === input.environmentId,
    )
    .toSorted((left, right) => {
      const timeDelta =
        input.sort === "oldest"
          ? left.createdAtMs - right.createdAtMs
          : right.createdAtMs - left.createdAtMs;
      return timeDelta || left.id.localeCompare(right.id);
    });

  const environmentOptions: ApprovalQueueEnvironmentOption[] = [...envCounts.entries()]
    .map(([environmentId, info]) => ({
      environmentId,
      label: info.label,
      count: info.count,
    }))
    .toSorted((left, right) => right.count - left.count || left.label.localeCompare(right.label));

  return {
    entries: filtered,
    totalCount,
    scopedCount: scopedEntries.length,
    hiddenByProjectScopeCount,
    environmentOptions,
  };
}
