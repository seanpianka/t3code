import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { Atom } from "effect/reactivity";

import { environmentThreadDetails, environmentThreadShells } from "~/state/threads";
import { selectThreadsWithPendingApprovals, type RawThreadApproval } from "./approvalQueue.logic";

/**
 * Cheap shell-only count of threads waiting on approval across all environments.
 * Opens zero thread detail subscriptions.
 */
export const pendingApprovalThreadCountAtom = Atom.make((get) => {
  const threads = get(environmentThreadShells.threadShellsAtom);
  return selectThreadsWithPendingApprovals(threads).length;
}).pipe(Atom.withLabel("web-approval-queue-thread-count"));

/**
 * Live approval requests across all threads (including delegated subagents) in all environments.
 * Only subscribes to detail atoms for threads whose shell currently reports `hasPendingApprovals`.
 */
export const allPendingApprovalsAtom = Atom.make((get): ReadonlyArray<RawThreadApproval> => {
  const threads = get(environmentThreadShells.threadShellsAtom);
  const pendingThreads = selectThreadsWithPendingApprovals(threads);
  const results: RawThreadApproval[] = [];
  for (const thread of pendingThreads) {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const pending = get(environmentThreadDetails.pendingRequestsAtom(ref));
    if (!pending) continue;
    for (const approval of pending.approvals) {
      results.push({ thread, approval });
    }
  }
  return results;
}).pipe(Atom.withLabel("web-approval-queue-all-pending"));
