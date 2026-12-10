import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

function createLocalStorageStub(): Storage {
  const store = new Map<string, string>();
  return {
    clear: () => {
      store.clear();
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

async function importFreshStore() {
  vi.resetModules();
  return import("./catchUpStore");
}

describe("catchUpStore", () => {
  let localStorageStub: Storage;

  beforeEach(() => {
    localStorageStub = createLocalStorageStub();
    vi.stubGlobal("window", { localStorage: localStorageStub });
    vi.stubGlobal("localStorage", localStorageStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("initializes dock placement, right pane width, and project scope with defaults", async () => {
    const { useCatchUpStore } = await importFreshStore();

    const state = useCatchUpStore.getState();
    expect(state.dockPlacement).toBe("right");
    expect(state.leftShelfMode).toBe("full");
    expect(state.leftShelfHeightPercent).toBe(50);
    expect(state.rightPaneWidth).toBe(420);
    expect(state.projectScope).toBe("follow-sidebar");
  });

  it("clamps right pane width to integer bounds and falls back to default for non-finite values", async () => {
    const { clampCatchUpRightPaneWidth } = await importFreshStore();

    expect(clampCatchUpRightPaneWidth(420)).toBe(420);
    expect(clampCatchUpRightPaneWidth(412.6)).toBe(413);
    expect(clampCatchUpRightPaneWidth(412.4)).toBe(412);
    expect(clampCatchUpRightPaneWidth(200)).toBe(320);
    expect(clampCatchUpRightPaneWidth(900)).toBe(560);
    expect(clampCatchUpRightPaneWidth(Number.NaN)).toBe(420);
    expect(clampCatchUpRightPaneWidth(Number.POSITIVE_INFINITY)).toBe(420);
    expect(clampCatchUpRightPaneWidth(Number.NEGATIVE_INFINITY)).toBe(420);
  });

  it("persists dock placement changes via setDockPlacement and toggleDockPlacement", async () => {
    const { useCatchUpStore } = await importFreshStore();

    useCatchUpStore.getState().setDockPlacement("left");
    expect(useCatchUpStore.getState().dockPlacement).toBe("left");
    expect(localStorageStub.getItem("t3code:catch-up-dock:v1")).toBe("left");

    useCatchUpStore.getState().toggleDockPlacement();
    expect(useCatchUpStore.getState().dockPlacement).toBe("right");
    expect(localStorageStub.getItem("t3code:catch-up-dock:v1")).toBe("right");

    useCatchUpStore.getState().toggleDockPlacement();
    expect(useCatchUpStore.getState().dockPlacement).toBe("left");
    expect(localStorageStub.getItem("t3code:catch-up-dock:v1")).toBe("left");
  });

  it("clamps and persists right pane width changes via setRightPaneWidth", async () => {
    const { useCatchUpStore } = await importFreshStore();

    useCatchUpStore.getState().setRightPaneWidth(445.7);
    expect(useCatchUpStore.getState().rightPaneWidth).toBe(446);
    expect(localStorageStub.getItem("t3code:catch-up-right-width:v1")).toBe("446");

    useCatchUpStore.getState().setRightPaneWidth(120);
    expect(useCatchUpStore.getState().rightPaneWidth).toBe(320);
    expect(localStorageStub.getItem("t3code:catch-up-right-width:v1")).toBe("320");

    useCatchUpStore.getState().setRightPaneWidth(999);
    expect(useCatchUpStore.getState().rightPaneWidth).toBe(560);
    expect(localStorageStub.getItem("t3code:catch-up-right-width:v1")).toBe("560");

    useCatchUpStore.getState().setRightPaneWidth(Number.NaN);
    expect(useCatchUpStore.getState().rightPaneWidth).toBe(420);
    expect(localStorageStub.getItem("t3code:catch-up-right-width:v1")).toBe("420");
  });

  it("persists project scope changes via setProjectScope", async () => {
    const { useCatchUpStore } = await importFreshStore();

    useCatchUpStore.getState().setProjectScope("all");
    expect(useCatchUpStore.getState().projectScope).toBe("all");
    expect(localStorageStub.getItem("t3code:catch-up-project-scope:v1")).toBe("all");

    useCatchUpStore.getState().setProjectScope("follow-sidebar");
    expect(useCatchUpStore.getState().projectScope).toBe("follow-sidebar");
    expect(localStorageStub.getItem("t3code:catch-up-project-scope:v1")).toBe("follow-sidebar");
  });

  it("rehydrates valid persisted values from localStorage on module load", async () => {
    localStorageStub.setItem("t3code:catch-up-dock:v1", "left");
    localStorageStub.setItem("t3code:catch-up-right-width:v1", "460.4");
    localStorageStub.setItem("t3code:catch-up-project-scope:v1", "all");

    const { useCatchUpStore } = await importFreshStore();
    const state = useCatchUpStore.getState();

    expect(state.dockPlacement).toBe("left");
    expect(state.rightPaneWidth).toBe(460);
    expect(state.projectScope).toBe("all");
  });

  it("falls back to defaults and clamps out-of-range values for invalid persisted localStorage", async () => {
    localStorageStub.setItem("t3code:catch-up-dock:v1", "bottom");
    localStorageStub.setItem("t3code:catch-up-right-width:v1", "not-a-number");
    localStorageStub.setItem("t3code:catch-up-project-scope:v1", "unknown-scope");

    const { useCatchUpStore } = await importFreshStore();
    const invalidState = useCatchUpStore.getState();
    expect(invalidState.dockPlacement).toBe("right");
    expect(invalidState.rightPaneWidth).toBe(420);
    expect(invalidState.projectScope).toBe("follow-sidebar");

    localStorageStub.setItem("t3code:catch-up-right-width:v1", "   ");
    const blankWidthStore = await importFreshStore();
    expect(blankWidthStore.useCatchUpStore.getState().rightPaneWidth).toBe(420);

    localStorageStub.setItem("t3code:catch-up-right-width:v1", "9999");
    const clampedWidthStore = await importFreshStore();
    expect(clampedWidthStore.useCatchUpStore.getState().rightPaneWidth).toBe(560);
  });

  it("persists and clamps left shelf mode and height percent", async () => {
    const { useCatchUpStore, clampCatchUpLeftShelfHeightPercent } = await importFreshStore();

    expect(clampCatchUpLeftShelfHeightPercent(10)).toBe(20);
    expect(clampCatchUpLeftShelfHeightPercent(95)).toBe(85);
    expect(clampCatchUpLeftShelfHeightPercent(Number.NaN)).toBe(50);

    useCatchUpStore.getState().toggleLeftShelfMode();
    expect(useCatchUpStore.getState().leftShelfMode).toBe("split");
    expect(localStorageStub.getItem("t3code:catch-up-left-mode:v1")).toBe("split");

    useCatchUpStore.getState().setLeftShelfHeightPercent(63.6);
    expect(useCatchUpStore.getState().leftShelfHeightPercent).toBe(64);
    expect(localStorageStub.getItem("t3code:catch-up-left-height:v1")).toBe("64");

    const rehydrated = await importFreshStore();
    expect(rehydrated.useCatchUpStore.getState().leftShelfMode).toBe("split");
    expect(rehydrated.useCatchUpStore.getState().leftShelfHeightPercent).toBe(64);
  });
});
