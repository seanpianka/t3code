import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type {
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import type {
  EnvironmentId,
  OrchestrationV2ThreadProjection,
  ScopedThreadRef,
} from "@t3tools/contracts";

import { formatCatchUpExcerpt } from "./catchUpQueue.logic";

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

export interface ApprovalEnrichedFile {
  readonly path: string;
  readonly operation?: string;
  readonly additions?: number;
  readonly deletions?: number;
}

export interface ApprovalEnrichment {
  readonly files: ReadonlyArray<ApprovalEnrichedFile>;
  readonly diffPreview: string | null;
  readonly fallbackDetail: string | null;
  readonly fallbackReason: string | null;
}

export interface RawThreadApproval {
  readonly thread: EnvironmentThreadShell;
  readonly approval: ThreadPendingApproval;
  readonly enrichment?: ApprovalEnrichment | null;
}

export interface RawThreadUserInput {
  readonly thread: EnvironmentThreadShell;
  readonly userInput: ThreadPendingUserInput;
}

interface NeedsYouEntryBase {
  readonly id: string;
  readonly threadKey: string;
  readonly thread: EnvironmentThreadShell;
  readonly threadRef: ScopedThreadRef;
  readonly createdAtMs: number;
  readonly isSubagent: boolean;
  readonly parentThreadRef: ScopedThreadRef | null;
  readonly parentTitle: string | null;
  readonly projectName: string | null;
  readonly environmentName: string | null;
}

export type NeedsYouEntry =
  | (NeedsYouEntryBase & {
      readonly kind: "approval";
      readonly approval: ThreadPendingApproval;
      readonly enrichment?: ApprovalEnrichment | null;
    })
  | (NeedsYouEntryBase & {
      readonly kind: "input";
      readonly userInput: ThreadPendingUserInput;
    })
  | (NeedsYouEntryBase & {
      readonly kind: "request";
      readonly guestMessageCount: number;
    })
  | (NeedsYouEntryBase & {
      readonly kind: "approval-loading" | "input-loading";
    });

export interface BuildNeedsYouQueueInput {
  readonly rawApprovals: ReadonlyArray<RawThreadApproval>;
  readonly rawUserInputs: ReadonlyArray<RawThreadUserInput>;
  readonly allThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly environmentId: EnvironmentId | "all";
  readonly sort: ApprovalQueueSort;
  readonly scopedProjectKeys?: ReadonlySet<string> | null;
  readonly resolveProjectName?: (thread: EnvironmentThreadShell) => string | null;
  readonly resolveEnvironmentName?: (environmentId: EnvironmentId) => string | null;
}

export interface NeedsYouQueueResult {
  readonly entries: ReadonlyArray<NeedsYouEntry>;
  readonly approvalEntries: ReadonlyArray<NeedsYouEntry>;
  readonly inputEntries: ReadonlyArray<NeedsYouEntry>;
  readonly approvalCount: number;
  readonly inputCount: number;
  readonly requestCount: number;
  readonly totalCount: number;
  readonly hiddenByProjectScopeCount: number;
  readonly environmentOptions: ReadonlyArray<ApprovalQueueEnvironmentOption>;
}

const GENERIC_APPROVAL_DETAILS = new Set([
  "changed files",
  "file change",
  "ran command",
  "command",
]);

export function isGenericApprovalDetail(detail: string | undefined): boolean {
  if (!detail) return true;
  const trimmed = detail.trim();
  if (trimmed.length === 0) return true;
  return GENERIC_APPROVAL_DETAILS.has(trimmed.toLowerCase());
}

function buildDiffPreview(item: {
  readonly diffStr?: string | undefined;
  readonly oldStr?: string | undefined;
  readonly newStr?: string | undefined;
}): string | null {
  const raw =
    item.diffStr?.trim() ||
    (item.oldStr !== undefined || item.newStr !== undefined
      ? [
          ...(item.oldStr
            ? item.oldStr
                .split(/\r?\n/)
                .slice(0, 12)
                .map((line) => `- ${line}`)
            : []),
          ...(item.newStr
            ? item.newStr
                .split(/\r?\n/)
                .slice(0, 12)
                .map((line) => `+ ${line}`)
            : []),
        ].join("\n")
      : "");
  if (!raw) return null;
  const lines = raw.split(/\r?\n/);
  if (lines.length <= 24) return raw;
  return `${lines.slice(0, 24).join("\n")}\n… (${lines.length - 24} more lines)`;
}

export function extractApprovalEnrichment(
  projection: OrchestrationV2ThreadProjection,
  approval: ThreadPendingApproval,
): ApprovalEnrichment | null {
  const request = projection.runtimeRequests.find(
    (candidate) => candidate.id === approval.requestId,
  );
  const approvalItem = projection.turnItems.findLast(
    (candidate) =>
      candidate.type === "approval_request" && candidate.requestId === approval.requestId,
  );
  const targetRunId = approvalItem?.runId ?? projection.runs.at(-1)?.id ?? null;
  const targetNativeId =
    approvalItem?.nativeItemRef?.nativeId ?? request?.nativeRequestRef?.nativeId ?? null;

  const files: ApprovalEnrichedFile[] = [];
  let diffPreview: string | null = null;
  let fallbackDetail: string | null = null;

  if (approval.requestKind === "file-change") {
    const matchedFileChange =
      (targetNativeId !== null
        ? projection.turnItems.findLast(
            (candidate) =>
              candidate.type === "file_change" &&
              candidate.nativeItemRef?.nativeId === targetNativeId,
          )
        : undefined) ??
      projection.turnItems.findLast(
        (candidate) =>
          candidate.type === "file_change" &&
          (targetRunId === null || candidate.runId === targetRunId) &&
          (candidate.status === "waiting" || candidate.status === "running"),
      ) ??
      projection.turnItems.findLast(
        (candidate) =>
          candidate.type === "file_change" &&
          (targetRunId === null || candidate.runId === targetRunId),
      );

    if (matchedFileChange && matchedFileChange.type === "file_change") {
      if (matchedFileChange.changes && matchedFileChange.changes.length > 0) {
        for (const change of matchedFileChange.changes) {
          files.push({
            path: change.path,
            operation: change.operation,
          });
        }
      } else if (matchedFileChange.fileName) {
        files.push({
          path: matchedFileChange.fileName,
          ...(matchedFileChange.additions !== undefined
            ? { additions: matchedFileChange.additions }
            : {}),
          ...(matchedFileChange.deletions !== undefined
            ? { deletions: matchedFileChange.deletions }
            : {}),
        });
      }
      diffPreview = buildDiffPreview(matchedFileChange);
    }
  } else if (approval.requestKind === "command" && isGenericApprovalDetail(approval.detail)) {
    const matchedCommand =
      (targetNativeId !== null
        ? projection.turnItems.findLast(
            (candidate) =>
              candidate.type === "command_execution" &&
              candidate.nativeItemRef?.nativeId === targetNativeId,
          )
        : undefined) ??
      projection.turnItems.findLast(
        (candidate) =>
          candidate.type === "command_execution" &&
          (targetRunId === null || candidate.runId === targetRunId) &&
          (candidate.status === "waiting" || candidate.status === "running"),
      );
    if (
      matchedCommand &&
      matchedCommand.type === "command_execution" &&
      matchedCommand.input.trim()
    ) {
      fallbackDetail = matchedCommand.input;
    }
  }

  let fallbackReason: string | null = null;
  if (!approval.reason?.trim()) {
    for (let index = projection.visibleTurnItems.length - 1; index >= 0; index -= 1) {
      const row = projection.visibleTurnItems[index];
      if (!row || row.item.type !== "assistant_message") continue;
      if (targetRunId !== null && row.item.runId !== targetRunId) continue;
      const text = row.item.text.trim();
      if (text.length === 0) continue;
      fallbackReason = formatCatchUpExcerpt(text, 180);
      break;
    }
  }

  if (
    files.length === 0 &&
    diffPreview === null &&
    fallbackDetail === null &&
    fallbackReason === null
  ) {
    return null;
  }

  return {
    files,
    diffPreview,
    fallbackDetail,
    fallbackReason,
  };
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

export function selectThreadsWithPendingUserInputs(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<EnvironmentThreadShell> {
  return threads.filter(
    (thread) =>
      thread.deletedAt === null &&
      thread.archivedAt === null &&
      thread.hasPendingUserInput === true,
  );
}

export function selectThreadsWithPendingGuestRequests(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): ReadonlyArray<EnvironmentThreadShell> {
  return threads.filter(
    (thread) =>
      thread.deletedAt === null &&
      thread.archivedAt === null &&
      (thread.pendingGuestMessageCount ?? 0) > 0,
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
    hiddenByProjectScopeCount,
    environmentOptions,
  };
}

export function buildNeedsYouQueue(input: BuildNeedsYouQueueInput): NeedsYouQueueResult {
  const threadByKey = new Map(
    input.allThreads.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      thread,
    ]),
  );
  const activeProjectScope =
    input.scopedProjectKeys && input.scopedProjectKeys.size > 0 ? input.scopedProjectKeys : null;

  const scopedEntries: NeedsYouEntry[] = [];
  const envCounts = new Map<EnvironmentId, { label: string; count: number }>();
  const approvalThreadKeysWithDetails = new Set<string>();
  const userInputThreadKeysWithDetails = new Set<string>();
  let totalCount = 0;
  let hiddenByProjectScopeCount = 0;

  const makeBase = (
    thread: EnvironmentThreadShell,
    id: string,
    createdAtMs: number,
  ): NeedsYouEntryBase => {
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

    return {
      id,
      threadKey: key,
      thread,
      threadRef,
      createdAtMs,
      isSubagent: parentRef !== null,
      parentThreadRef: parentRef,
      parentTitle: parentThread?.title ?? null,
      projectName: input.resolveProjectName?.(thread) ?? null,
      environmentName,
    };
  };

  const checkProjectScope = (thread: EnvironmentThreadShell): boolean => {
    const matchesProjectScope =
      activeProjectScope === null ||
      activeProjectScope.has(`${thread.environmentId}:${thread.projectId}`);
    if (!matchesProjectScope) {
      if (input.environmentId === "all" || thread.environmentId === input.environmentId) {
        hiddenByProjectScopeCount += 1;
      }
      return false;
    }
    return true;
  };

  for (const { thread, approval, enrichment } of input.rawApprovals) {
    if (thread.deletedAt !== null || thread.archivedAt !== null) continue;
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    approvalThreadKeysWithDetails.add(key);
    totalCount += 1;
    if (!checkProjectScope(thread)) continue;
    scopedEntries.push({
      ...makeBase(
        thread,
        `${key}:approval:${approval.requestId}`,
        parseIsoMs(approval.createdAt) || parseIsoMs(thread.updatedAt),
      ),
      kind: "approval",
      approval,
      ...(enrichment !== undefined ? { enrichment } : {}),
    });
  }

  for (const { thread, userInput } of input.rawUserInputs) {
    if (thread.deletedAt !== null || thread.archivedAt !== null) continue;
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    userInputThreadKeysWithDetails.add(key);
    totalCount += 1;
    if (!checkProjectScope(thread)) continue;
    scopedEntries.push({
      ...makeBase(
        thread,
        `${key}:input:${userInput.requestId}`,
        parseIsoMs(userInput.createdAt) ||
          parseIsoMs(thread.pendingUserInputAt) ||
          parseIsoMs(thread.updatedAt),
      ),
      kind: "input",
      userInput,
    });
  }

  for (const thread of selectThreadsWithPendingApprovals(input.allThreads)) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    if (approvalThreadKeysWithDetails.has(key)) continue;
    totalCount += 1;
    if (!checkProjectScope(thread)) continue;
    scopedEntries.push({
      ...makeBase(thread, `${key}:approval-loading`, parseIsoMs(thread.updatedAt)),
      kind: "approval-loading",
    });
  }

  for (const thread of selectThreadsWithPendingUserInputs(input.allThreads)) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    if (userInputThreadKeysWithDetails.has(key)) continue;
    totalCount += 1;
    if (!checkProjectScope(thread)) continue;
    scopedEntries.push({
      ...makeBase(
        thread,
        `${key}:input-loading`,
        parseIsoMs(thread.pendingUserInputAt) || parseIsoMs(thread.updatedAt),
      ),
      kind: "input-loading",
    });
  }

  for (const thread of selectThreadsWithPendingGuestRequests(input.allThreads)) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    totalCount += 1;
    if (!checkProjectScope(thread)) continue;
    scopedEntries.push({
      ...makeBase(thread, `${key}:request`, parseIsoMs(thread.updatedAt)),
      kind: "request",
      guestMessageCount: thread.pendingGuestMessageCount ?? 1,
    });
  }

  const sortByTime = (left: NeedsYouEntry, right: NeedsYouEntry) => {
    const timeDelta =
      input.sort === "oldest"
        ? left.createdAtMs - right.createdAtMs
        : right.createdAtMs - left.createdAtMs;
    return timeDelta || left.id.localeCompare(right.id);
  };

  const envFiltered = scopedEntries.filter(
    (entry) => input.environmentId === "all" || entry.thread.environmentId === input.environmentId,
  );
  const approvalEntries = envFiltered
    .filter((entry) => entry.kind === "approval" || entry.kind === "approval-loading")
    .toSorted(sortByTime);
  const inputEntries = envFiltered
    .filter((entry) => entry.kind !== "approval" && entry.kind !== "approval-loading")
    .toSorted(sortByTime);
  const filtered = [...approvalEntries, ...inputEntries];

  const approvalCount = approvalEntries.length;
  let inputCount = 0;
  let requestCount = 0;
  for (const entry of inputEntries) {
    if (entry.kind === "input" || entry.kind === "input-loading") inputCount += 1;
    else requestCount += 1;
  }

  const environmentOptions: ApprovalQueueEnvironmentOption[] = [...envCounts.entries()]
    .map(([environmentId, info]) => ({
      environmentId,
      label: info.label,
      count: info.count,
    }))
    .toSorted((left, right) => right.count - left.count || left.label.localeCompare(right.label));

  return {
    entries: filtered,
    approvalEntries,
    inputEntries,
    approvalCount,
    inputCount,
    requestCount,
    totalCount,
    hiddenByProjectScopeCount,
    environmentOptions,
  };
}
