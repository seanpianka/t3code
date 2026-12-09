import { afterEach, describe, expect, it } from "vite-plus/test";

import { PERSISTED_STATE_KEY, useUiStateStore } from "../../uiStateStore";
import {
  WINDOW_SCOPE_STORAGE_KEY,
  buildWindowScopeUrl,
  parseWindowScopeSearchParams,
  readInitialWindowScope,
  resolveEffectiveWindowProjectScopeKeys,
  useWindowScopeStore,
} from "./windowScopeStore";

function createMemoryStorage(initial?: Record<string, string>): Storage {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

function readEffectiveProjectScopeKeys(): readonly string[] {
  return resolveEffectiveWindowProjectScopeKeys(
    useWindowScopeStore.getState().projectScopeKeys,
    useUiStateStore.getState().sidebarProjectScopeKeys,
  );
}

describe("windowScopeStore", () => {
  const initialUiState = useUiStateStore.getState();

  afterEach(() => {
    useUiStateStore.setState(initialUiState, true);
    useWindowScopeStore.getState().rehydrateForTests("", createMemoryStorage());
  });

  it("parses ?env= and ?projects= search params with trimming, deduping, and empty clears", () => {
    expect(
      parseWindowScopeSearchParams(
        "?env=env-work, env-staging , env-work &projects=proj-a,proj-b,proj-a",
      ),
    ).toEqual({
      hasEnv: true,
      environmentIds: ["env-work", "env-staging"],
      hasProjects: true,
      projectScopeKeys: ["proj-a", "proj-b"],
    });

    expect(parseWindowScopeSearchParams("?env=&projects=")).toEqual({
      hasEnv: true,
      environmentIds: [],
      hasProjects: true,
      projectScopeKeys: [],
    });

    expect(parseWindowScopeSearchParams("")).toEqual({
      hasEnv: false,
      environmentIds: [],
      hasProjects: false,
      projectScopeKeys: null,
    });
  });

  it("synchronously captures ?env= and ?projects= boot seeds into sessionStorage and survives route search loss", () => {
    const storage = createMemoryStorage();
    const initial = readInitialWindowScope("?env=env-work,env-staging&projects=proj-a", storage);

    expect(initial).toEqual({
      environmentIds: ["env-work", "env-staging"],
      projectScopeKeys: ["proj-a"],
    });

    const persistedRaw = storage.getItem(WINDOW_SCOPE_STORAGE_KEY);
    expect(persistedRaw).not.toBeNull();
    expect(JSON.parse(persistedRaw!)).toEqual({
      environmentIds: ["env-work", "env-staging"],
      projectScopeKeys: ["proj-a"],
    });

    // Simulate _chat.index.tsx redirecting to /draft/... with empty search params.
    const afterRedirect = readInitialWindowScope("", storage);
    expect(afterRedirect).toEqual({
      environmentIds: ["env-work", "env-staging"],
      projectScopeKeys: ["proj-a"],
    });
  });

  it("keeps two independent window Storage instances completely isolated", () => {
    const window1Storage = createMemoryStorage();
    const window2Storage = createMemoryStorage();

    useWindowScopeStore.getState().rehydrateForTests("?env=env-work", window1Storage);
    useWindowScopeStore.getState().setProjectScopeKeys(["proj-work"]);

    useWindowScopeStore.getState().rehydrateForTests("?env=env-local", window2Storage);
    useWindowScopeStore.getState().setProjectScopeKeys(["proj-local"]);

    expect(readInitialWindowScope("", window1Storage)).toEqual({
      environmentIds: ["env-work"],
      projectScopeKeys: ["proj-work"],
    });
    expect(readInitialWindowScope("", window2Storage)).toEqual({
      environmentIds: ["env-local"],
      projectScopeKeys: ["proj-local"],
    });
  });

  it("falls back to useUiStateStore.sidebarProjectScopeKeys when projectScopeKeys is null", () => {
    const storage = createMemoryStorage();
    useUiStateStore.setState({ sidebarProjectScopeKeys: ["global-proj-1", "global-proj-2"] });
    useWindowScopeStore.getState().rehydrateForTests("", storage);

    expect(useWindowScopeStore.getState().projectScopeKeys).toBeNull();
    expect(readEffectiveProjectScopeKeys()).toEqual(["global-proj-1", "global-proj-2"]);

    useWindowScopeStore.getState().setProjectScopeKeys(["window-proj-1"]);
    expect(readEffectiveProjectScopeKeys()).toEqual(["window-proj-1"]);
  });

  it("updates only sessionStorage on setProjectScopeKeys and resetWindowScope without mutating useUiStateStore or localStorage", () => {
    const storage = createMemoryStorage();
    const fakeLocalStorage = createMemoryStorage({
      [PERSISTED_STATE_KEY]: JSON.stringify({ sidebarProjectScopeKeys: ["global-proj"] }),
    });
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        ...originalWindow,
        localStorage: fakeLocalStorage,
      },
    });
    try {
      useUiStateStore.setState({ sidebarProjectScopeKeys: ["global-proj"] });
      useWindowScopeStore.getState().rehydrateForTests("?env=env-work", storage);

      useWindowScopeStore.getState().setProjectScopeKeys(["window-proj"]);
      expect(JSON.parse(storage.getItem(WINDOW_SCOPE_STORAGE_KEY)!)).toEqual({
        environmentIds: ["env-work"],
        projectScopeKeys: ["window-proj"],
      });
      expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual(["global-proj"]);
      expect(
        JSON.parse(fakeLocalStorage.getItem(PERSISTED_STATE_KEY)!).sidebarProjectScopeKeys,
      ).toEqual(["global-proj"]);

      useWindowScopeStore.getState().resetWindowScope();
      expect(useWindowScopeStore.getState().environmentIds).toEqual([]);
      expect(useWindowScopeStore.getState().projectScopeKeys).toEqual([]);
      expect(JSON.parse(storage.getItem(WINDOW_SCOPE_STORAGE_KEY)!)).toEqual({
        environmentIds: [],
        projectScopeKeys: [],
      });
      expect(readEffectiveProjectScopeKeys()).toEqual([]);
      expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual(["global-proj"]);
      expect(
        JSON.parse(fakeLocalStorage.getItem(PERSISTED_STATE_KEY)!).sidebarProjectScopeKeys,
      ).toEqual(["global-proj"]);
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow,
      });
    }
  });

  it("builds a clean root URL with ?env= and optional ?projects= without leaking stale path or hash", () => {
    const envOnly = buildWindowScopeUrl("https://app.t3.codes/env-old/thread-99?stale=1#section", {
      environmentIds: ["env-work"],
    });
    const envOnlyUrl = new URL(envOnly);
    expect(envOnlyUrl.origin).toBe("https://app.t3.codes");
    expect(envOnlyUrl.pathname).toBe("/");
    expect(envOnlyUrl.hash).toBe("");
    expect(envOnlyUrl.searchParams.has("stale")).toBe(false);
    expect(parseWindowScopeSearchParams(envOnlyUrl.search)).toEqual({
      hasEnv: true,
      environmentIds: ["env-work"],
      hasProjects: false,
      projectScopeKeys: null,
    });

    const withBoth = buildWindowScopeUrl("http://localhost:5733/draft/d1#top", {
      environmentIds: ["env-work", "env-staging", "env-work"],
      projectScopeKeys: ["proj-a", "proj-b"],
    });
    const withBothUrl = new URL(withBoth);
    expect(withBothUrl.origin).toBe("http://localhost:5733");
    expect(withBothUrl.pathname).toBe("/");
    expect(withBothUrl.hash).toBe("");
    expect(parseWindowScopeSearchParams(withBothUrl.search)).toEqual({
      hasEnv: true,
      environmentIds: ["env-work", "env-staging"],
      hasProjects: true,
      projectScopeKeys: ["proj-a", "proj-b"],
    });
  });
});
