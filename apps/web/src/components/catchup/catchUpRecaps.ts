import { useAtomValue } from "@effect/atom-react";
import { ThreadSnapshotLoader } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import { AsyncResult, Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "~/connection/runtime";
import { environmentSession } from "~/state/session";
import { environmentThreadStateAtom } from "~/state/threads";
import { extractCatchUpRecap, type CatchUpItem, type CatchUpRecap } from "./catchUpQueue.logic";

export type CatchUpRecapState =
  | { readonly status: "idle"; readonly recap: null }
  | { readonly status: "loading"; readonly recap: null }
  | { readonly status: "ready"; readonly recap: CatchUpRecap }
  | { readonly status: "unavailable"; readonly recap: null };

const RECAP_CACHE_TTL_MS = 2 * 60_000;
const MAX_CONCURRENT_RECAP_FETCHES = 3;
const recapFetchSemaphore = Semaphore.makeUnsafe(MAX_CONCURRENT_RECAP_FETCHES);

const IDLE_ATOM = Atom.make<AsyncResult.AsyncResult<CatchUpRecap | null, never>>(
  AsyncResult.initial(false),
).pipe(Atom.withLabel("web-catch-up-recap:idle"));

function encodeRecapAtomKey(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  cacheKey: string,
): string {
  return `${environmentId}\0${threadId}\0${cacheKey}`;
}

function decodeRecapAtomKey(atomKey: string): {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
} {
  const first = atomKey.indexOf("\0");
  const second = atomKey.indexOf("\0", first + 1);
  return {
    environmentId: atomKey.slice(0, first) as EnvironmentId,
    threadId: atomKey.slice(first + 1, second) as ThreadId,
  };
}

const catchUpRecapAtomFamily = Atom.family((atomKey: string) =>
  connectionAtomRuntime
    .atom((get) => {
      const { environmentId, threadId } = decodeRecapAtomKey(atomKey);
      const inMemory = get.once(environmentThreadStateAtom(environmentId, threadId));
      if (AsyncResult.isSuccess(inMemory) && Option.isSome(inMemory.value.data)) {
        return Effect.succeed(extractCatchUpRecap(inMemory.value.data.value));
      }

      const prepared = Option.getOrNull(
        get(environmentSession.preparedConnectionValueAtom(environmentId)),
      );
      if (prepared === null) {
        return Effect.succeed<CatchUpRecap | null>(null);
      }

      return Effect.gen(function* () {
        const loader = yield* ThreadSnapshotLoader;
        const result = yield* recapFetchSemaphore.withPermits(1)(
          loader.load(prepared, threadId, { deferTurns: true }),
        );
        if (result._tag !== "present") return null;
        return extractCatchUpRecap(result.snapshot.projection);
      });
    })
    .pipe(Atom.setIdleTTL(RECAP_CACHE_TTL_MS), Atom.withLabel(`web-catch-up-recap:${atomKey}`)),
);

export function useCatchUpRecap(item: CatchUpItem, enabled: boolean): CatchUpRecapState {
  const atom = enabled
    ? catchUpRecapAtomFamily(
        encodeRecapAtomKey(item.thread.environmentId, item.thread.id, item.recapCacheKey),
      )
    : IDLE_ATOM;
  const result = useAtomValue(atom);
  if (!enabled) return { status: "idle", recap: null };
  if (AsyncResult.isInitial(result) || AsyncResult.isWaiting(result)) {
    return { status: "loading", recap: null };
  }
  if (AsyncResult.isSuccess(result) && result.value !== null) {
    return { status: "ready", recap: result.value };
  }
  return { status: "unavailable", recap: null };
}
