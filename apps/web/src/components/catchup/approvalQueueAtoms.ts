import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";

import {
  environmentThreadDetails,
  environmentThreadShells,
  environmentThreadStateAtom,
} from "~/state/threads";
import {
  extractApprovalEnrichment,
  selectThreadsWithPendingApprovals,
  selectThreadsWithPendingGuestRequests,
  selectThreadsWithPendingUserInputs,
  type RawThreadApproval,
  type RawThreadUserInput,
} from "./approvalQueue.logic";

/**
 * Cheap shell-only count of threads waiting on approval across all environments.
 * Opens zero thread detail subscriptions.
 */
export const pendingApprovalThreadCountAtom = Atom.make((get) => {
  const threads = get(environmentThreadShells.threadShellsAtom);
  return selectThreadsWithPendingApprovals(threads).length;
}).pipe(Atom.withLabel("web-approval-queue-thread-count"));

/**
 * Cheap shell-only count of threads waiting on user input across all environments.
 * Opens zero thread detail subscriptions.
 */
export const pendingUserInputThreadCountAtom = Atom.make((get) => {
  const threads = get(environmentThreadShells.threadShellsAtom);
  return selectThreadsWithPendingUserInputs(threads).length;
}).pipe(Atom.withLabel("web-user-input-queue-thread-count"));

/**
 * Cheap shell-only count of threads waiting on guest requests across all environments.
 * Opens zero thread detail subscriptions.
 */
export const pendingGuestRequestThreadCountAtom = Atom.make((get) => {
  const threads = get(environmentThreadShells.threadShellsAtom);
  return selectThreadsWithPendingGuestRequests(threads).length;
}).pipe(Atom.withLabel("web-guest-request-queue-thread-count"));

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
    const threadStateResult = get(environmentThreadStateAtom(thread.environmentId, thread.id));
    const projection =
      AsyncResult.isSuccess(threadStateResult) && Option.isSome(threadStateResult.value.data)
        ? threadStateResult.value.data.value
        : null;
    for (const approval of pending.approvals) {
      results.push({
        thread,
        approval,
        enrichment: projection ? extractApprovalEnrichment(projection, approval) : null,
      });
    }
  }
  return results;
}).pipe(Atom.withLabel("web-approval-queue-all-pending"));

/**
 * Live user-input requests across all threads (including delegated subagents) in all environments.
 * Only subscribes to detail atoms for threads whose shell currently reports `hasPendingUserInput`.
 */
export const allPendingUserInputsAtom = Atom.make((get): ReadonlyArray<RawThreadUserInput> => {
  const threads = get(environmentThreadShells.threadShellsAtom);
  const pendingThreads = selectThreadsWithPendingUserInputs(threads);
  const results: RawThreadUserInput[] = [];
  for (const thread of pendingThreads) {
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const pending = get(environmentThreadDetails.pendingRequestsAtom(ref));
    if (!pending) continue;
    for (const userInput of pending.userInputs) {
      results.push({ thread, userInput });
    }
  }
  return results;
}).pipe(Atom.withLabel("web-user-input-queue-all-pending"));
