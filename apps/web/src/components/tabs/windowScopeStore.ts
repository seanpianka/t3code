import { create } from "zustand";

import { useUiStateStore } from "../../uiStateStore";

export const WINDOW_SCOPE_STORAGE_KEY = "t3code:window-scope:v1";

export type WindowScopeStorage = Pick<Storage, "getItem" | "setItem">;

export interface WindowScopeState {
  readonly environmentIds: readonly string[];
  readonly projectScopeKeys: readonly string[] | null;
}

const DEFAULT_WINDOW_SCOPE_STATE: WindowScopeState = {
  environmentIds: [],
  projectScopeKeys: null,
};

function normalizeStringList(values: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function sameStringList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameNullableStringList(
  left: readonly string[] | null,
  right: readonly string[] | null,
): boolean {
  if (left === right) return true;
  if (left === null || right === null) return false;
  return sameStringList(left, right);
}

function resolveDefaultStorage(): WindowScopeStorage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function parsePersistedWindowScope(raw: string | null): WindowScopeState {
  if (!raw) {
    return DEFAULT_WINDOW_SCOPE_STATE;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return DEFAULT_WINDOW_SCOPE_STATE;
    }
    const candidate = parsed as {
      readonly environmentIds?: unknown;
      readonly projectScopeKeys?: unknown;
    };
    const environmentIds = Array.isArray(candidate.environmentIds)
      ? normalizeStringList(
          candidate.environmentIds.filter((item): item is string => typeof item === "string"),
        )
      : [];
    const projectScopeKeys =
      candidate.projectScopeKeys === null
        ? null
        : Array.isArray(candidate.projectScopeKeys)
          ? normalizeStringList(
              candidate.projectScopeKeys.filter((item): item is string => typeof item === "string"),
            )
          : null;
    return { environmentIds, projectScopeKeys };
  } catch {
    return DEFAULT_WINDOW_SCOPE_STATE;
  }
}

function writeWindowScopeToStorage(
  storage: WindowScopeStorage | null,
  state: WindowScopeState,
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(WINDOW_SCOPE_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

export function parseWindowScopeSearchParams(search: string): {
  readonly hasEnv: boolean;
  readonly environmentIds: readonly string[];
  readonly hasProjects: boolean;
  readonly projectScopeKeys: readonly string[] | null;
} {
  const params = new URLSearchParams(search);
  const hasEnv = params.has("env");
  const hasProjects = params.has("projects");
  const environmentIds = hasEnv
    ? normalizeStringList(params.getAll("env").flatMap((value) => value.split(",")))
    : [];
  const projectScopeKeys = hasProjects
    ? normalizeStringList(params.getAll("projects").flatMap((value) => value.split(",")))
    : null;
  return {
    hasEnv,
    environmentIds,
    hasProjects,
    projectScopeKeys,
  };
}

export function buildWindowScopeUrl(
  baseHref: string,
  input: {
    readonly environmentIds?: readonly string[];
    readonly projectScopeKeys?: readonly string[] | null;
  },
): string {
  const url = new URL("/", baseHref);
  const envIds = input.environmentIds ? normalizeStringList(input.environmentIds) : [];
  if (envIds.length > 0) {
    url.searchParams.set("env", envIds.join(","));
  }
  const projectKeys =
    input.projectScopeKeys != null ? normalizeStringList(input.projectScopeKeys) : [];
  if (projectKeys.length > 0) {
    url.searchParams.set("projects", projectKeys.join(","));
  }
  return url.toString();
}

export function readInitialWindowScope(
  search?: string,
  storage?: WindowScopeStorage | null,
): WindowScopeState {
  const resolvedStorage = storage === undefined ? resolveDefaultStorage() : storage;
  let storedRaw: string | null = null;
  if (resolvedStorage) {
    try {
      storedRaw = resolvedStorage.getItem(WINDOW_SCOPE_STORAGE_KEY);
    } catch {
      storedRaw = null;
    }
  }
  const persisted = parsePersistedWindowScope(storedRaw);
  const resolvedSearch = search ?? (typeof window !== "undefined" ? window.location.search : "");
  const parsed = parseWindowScopeSearchParams(resolvedSearch);
  const next: WindowScopeState = {
    environmentIds: parsed.hasEnv ? parsed.environmentIds : persisted.environmentIds,
    projectScopeKeys: parsed.hasProjects ? parsed.projectScopeKeys : persisted.projectScopeKeys,
  };
  if (parsed.hasEnv || parsed.hasProjects) {
    // Persist URL seeds immediately so index redirects cannot lose them.
    writeWindowScopeToStorage(resolvedStorage, next);
  }
  return next;
}

export interface WindowScopeStoreState extends WindowScopeState {
  readonly setEnvironmentIds: (ids: readonly string[]) => void;
  readonly toggleEnvironmentId: (id: string) => void;
  readonly setProjectScopeKeys: (keys: readonly string[] | null) => void;
  readonly resetWindowScope: () => void;
  readonly rehydrateForTests: (search?: string, storage?: WindowScopeStorage | null) => void;
}

let activeStorageOverride: WindowScopeStorage | null | undefined = undefined;

function currentWindowScopeStorage(): WindowScopeStorage | null {
  return activeStorageOverride === undefined ? resolveDefaultStorage() : activeStorageOverride;
}

export const useWindowScopeStore = create<WindowScopeStoreState>((set, get) => {
  const commit = (next: WindowScopeState): void => {
    const current = get();
    if (
      sameStringList(current.environmentIds, next.environmentIds) &&
      sameNullableStringList(current.projectScopeKeys, next.projectScopeKeys)
    ) {
      return;
    }
    writeWindowScopeToStorage(currentWindowScopeStorage(), next);
    set(next);
  };

  return {
    ...readInitialWindowScope(),
    setEnvironmentIds: (ids) => {
      const current = get();
      commit({
        environmentIds: normalizeStringList(ids),
        projectScopeKeys: current.projectScopeKeys,
      });
    },
    toggleEnvironmentId: (id) => {
      const trimmed = id.trim();
      if (trimmed.length === 0) return;
      const current = get();
      const nextEnvironmentIds = current.environmentIds.includes(trimmed)
        ? current.environmentIds.filter((candidate) => candidate !== trimmed)
        : [...current.environmentIds, trimmed];
      commit({
        environmentIds: nextEnvironmentIds,
        projectScopeKeys: current.projectScopeKeys,
      });
    },
    setProjectScopeKeys: (keys) => {
      const current = get();
      commit({
        environmentIds: current.environmentIds,
        projectScopeKeys: keys === null ? null : normalizeStringList(keys),
      });
    },
    resetWindowScope: () => {
      const next: WindowScopeState = { environmentIds: [], projectScopeKeys: [] };
      writeWindowScopeToStorage(currentWindowScopeStorage(), next);
      set(next);
    },
    rehydrateForTests: (search, storage) => {
      activeStorageOverride = storage;
      set(readInitialWindowScope(search, storage));
    },
  };
});

export function resolveEffectiveWindowProjectScopeKeys(
  windowProjectScopeKeys: readonly string[] | null,
  globalProjectScopeKeys: readonly string[],
): readonly string[] {
  return windowProjectScopeKeys ?? globalProjectScopeKeys;
}

export function useEffectiveWindowProjectScopeKeys(): readonly string[] {
  const windowKeys = useWindowScopeStore((state) => state.projectScopeKeys);
  const globalKeys = useUiStateStore((state) => state.sidebarProjectScopeKeys);
  return resolveEffectiveWindowProjectScopeKeys(windowKeys, globalKeys);
}
