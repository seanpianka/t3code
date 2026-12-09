import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { DraftId } from "../../composerDraftStore";
import type { ThreadRouteTarget } from "../../threadRoutes";
import {
  INITIAL_CHAT_TABS_STATE,
  MAX_CLOSED_CHAT_TABS,
  activateAdjacentTab,
  activateTab,
  activateTabAtIndex,
  closeOtherTabs,
  closeTab,
  createChatTabId,
  duplicateTab,
  openInNewTab,
  parsePersistedChatTabsState,
  promoteDraftInTabs,
  removeTabsForMissingTarget,
  reopenClosedTab,
  reorderTabs,
  syncActiveTabToRoute,
  threadRouteTargetsEqual,
  type ChatTabsState,
} from "./chatTab.logic";

function serverTarget(threadId: string, environmentId = "env-mac"): ThreadRouteTarget {
  return {
    kind: "server",
    threadRef: {
      environmentId: environmentId as EnvironmentId,
      threadId: threadId as ThreadId,
    },
  };
}

function draftTarget(draftId: string): ThreadRouteTarget {
  return {
    kind: "draft",
    draftId: draftId as DraftId,
  };
}

function makeSeqId(prefix = "tab"): () => string {
  let count = 0;
  return () => {
    count += 1;
    return `${prefix}-${count}`;
  };
}

function createMemorySessionStorage(options?: {
  readonly throwOnGet?: boolean;
  readonly throwOnSet?: boolean;
}): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      if (options?.throwOnGet) {
        throw new Error("storage blocked");
      }
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      if (options?.throwOnSet) {
        throw new Error("quota exceeded");
      }
      map.set(key, value);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("chatTab.logic", () => {
  describe("threadRouteTargetsEqual", () => {
    it("compares server targets by environmentId and threadId and draft targets by draftId", () => {
      expect(
        threadRouteTargetsEqual(serverTarget("t-1", "env-1"), serverTarget("t-1", "env-1")),
      ).toBe(true);
      expect(
        threadRouteTargetsEqual(serverTarget("t-1", "env-1"), serverTarget("t-2", "env-1")),
      ).toBe(false);
      expect(
        threadRouteTargetsEqual(serverTarget("t-1", "env-1"), serverTarget("t-1", "env-2")),
      ).toBe(false);
      expect(threadRouteTargetsEqual(draftTarget("d-1"), draftTarget("d-1"))).toBe(true);
      expect(threadRouteTargetsEqual(draftTarget("d-1"), draftTarget("d-2"))).toBe(false);
      expect(threadRouteTargetsEqual(serverTarget("d-1"), draftTarget("d-1"))).toBe(false);
    });
  });

  describe("createChatTabId", () => {
    it("generates UUIDs when Web Crypto is available and falls back to timestamp-counter format otherwise", () => {
      const id1 = createChatTabId();
      const id2 = createChatTabId();
      expect(id1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(id1).not.toBe(id2);

      vi.stubGlobal("crypto", {});
      const fallback1 = createChatTabId();
      const fallback2 = createChatTabId();
      expect(fallback1).toMatch(/^tab-\d+-\d+$/);
      expect(fallback2).toMatch(/^tab-\d+-\d+$/);
      expect(fallback1).not.toBe(fallback2);
    });
  });

  describe("syncActiveTabToRoute", () => {
    it("creates the first tab when state is empty", () => {
      const next = syncActiveTabToRoute(INITIAL_CHAT_TABS_STATE, serverTarget("t-1"), makeSeqId());
      expect(next).toEqual({
        tabs: [{ id: "tab-1", target: serverTarget("t-1") }],
        activeTabId: "tab-1",
        closedTabs: [],
      });
    });

    it("returns the same state reference when active tab already matches target", () => {
      const initial = syncActiveTabToRoute(
        INITIAL_CHAT_TABS_STATE,
        serverTarget("t-1"),
        makeSeqId(),
      );
      const synced = syncActiveTabToRoute(initial, serverTarget("t-1"));
      expect(synced).toBe(initial);
    });

    it("retargets only the active tab while preserving its id and duplicate targets in other tabs", () => {
      const createId = makeSeqId();
      let state = syncActiveTabToRoute(INITIAL_CHAT_TABS_STATE, serverTarget("t-1"), createId);
      state = openInNewTab(state, serverTarget("t-2"), { createId }).state;

      const retargeted = syncActiveTabToRoute(state, serverTarget("t-1"), createId);
      expect(retargeted.tabs).toEqual([
        { id: "tab-1", target: serverTarget("t-1") },
        { id: "tab-2", target: serverTarget("t-1") },
      ]);
      expect(retargeted.activeTabId).toBe("tab-2");
    });

    it("falls back to tabs[0] when activeTabId is missing or invalid", () => {
      const broken: ChatTabsState = {
        tabs: [
          { id: "tab-1", target: serverTarget("t-1") },
          { id: "tab-2", target: serverTarget("t-2") },
        ],
        activeTabId: "missing",
        closedTabs: [],
      };

      const matched = syncActiveTabToRoute(broken, serverTarget("t-1"));
      expect(matched.activeTabId).toBe("tab-1");
      expect(matched.tabs).toBe(broken.tabs);

      const retargeted = syncActiveTabToRoute(broken, serverTarget("t-3"));
      expect(retargeted.activeTabId).toBe("tab-1");
      expect(retargeted.tabs[0]).toEqual({ id: "tab-1", target: serverTarget("t-3") });
      expect(retargeted.tabs[1]).toEqual({ id: "tab-2", target: serverTarget("t-2") });
    });
  });

  describe("openInNewTab and duplicateTab", () => {
    it("opens duplicates of the same thread with unique IDs and inserts after the active tab", () => {
      const createId = makeSeqId();
      const first = openInNewTab(INITIAL_CHAT_TABS_STATE, serverTarget("t-1"), { createId });
      const second = openInNewTab(first.state, serverTarget("t-2"), { createId });
      const activatedFirst = activateTab(second.state, first.tab.id);
      const duplicateSameTarget = openInNewTab(activatedFirst, serverTarget("t-1"), { createId });

      expect(duplicateSameTarget.tab.id).toBe("tab-3");
      expect(duplicateSameTarget.state.tabs.map((t) => [t.id, t.target])).toEqual([
        ["tab-1", serverTarget("t-1")],
        ["tab-3", serverTarget("t-1")],
        ["tab-2", serverTarget("t-2")],
      ]);
      expect(duplicateSameTarget.state.activeTabId).toBe("tab-3");
    });

    it("respects activate: false while activating when no activeTabId existed", () => {
      const createId = makeSeqId();
      const first = openInNewTab(INITIAL_CHAT_TABS_STATE, serverTarget("t-1"), {
        activate: false,
        createId,
      });
      expect(first.state.activeTabId).toBe("tab-1");

      const background = openInNewTab(first.state, serverTarget("t-2"), {
        activate: false,
        createId,
      });
      expect(background.state.activeTabId).toBe("tab-1");
      expect(background.state.tabs.map((t) => t.id)).toEqual(["tab-1", "tab-2"]);
    });

    it("duplicates a specific tab immediately after the source and activates the copy", () => {
      const createId = makeSeqId();
      let state = openInNewTab(INITIAL_CHAT_TABS_STATE, serverTarget("t-1"), { createId }).state;
      state = openInNewTab(state, serverTarget("t-2"), { createId }).state;

      const duplicated = duplicateTab(state, "tab-1", createId);
      expect(duplicated.tab).toEqual({ id: "tab-3", target: serverTarget("t-1") });
      expect(duplicated.state.tabs.map((t) => t.id)).toEqual(["tab-1", "tab-3", "tab-2"]);
      expect(duplicated.state.activeTabId).toBe("tab-3");

      const missing = duplicateTab(state, "nope", createId);
      expect(missing.tab).toBeNull();
      expect(missing.state).toBe(state);
    });
  });

  describe("activateTab, activateAdjacentTab, activateTabAtIndex", () => {
    it("activates tabs directly, adjacently with wrapping, and by index", () => {
      const createId = makeSeqId();
      let state = openInNewTab(INITIAL_CHAT_TABS_STATE, serverTarget("t-1"), { createId }).state;
      state = openInNewTab(state, serverTarget("t-2"), { createId }).state;
      state = openInNewTab(state, serverTarget("t-3"), { createId }).state;

      expect(activateTab(state, "tab-3")).toBe(state);
      expect(activateTab(state, "missing")).toBe(state);

      const wrappedNext = activateAdjacentTab(state, 1);
      expect(wrappedNext.activeTab?.id).toBe("tab-1");
      expect(wrappedNext.state.activeTabId).toBe("tab-1");

      const wrappedPrev = activateAdjacentTab(wrappedNext.state, -1);
      expect(wrappedPrev.activeTab?.id).toBe("tab-3");

      const atIndex = activateTabAtIndex(state, 1);
      expect(atIndex.activeTab?.id).toBe("tab-2");
      expect(atIndex.state.activeTabId).toBe("tab-2");

      expect(activateTabAtIndex(state, -1)).toEqual({ state, activeTab: null });
      expect(activateTabAtIndex(state, 99)).toEqual({ state, activeTab: null });
      expect(activateAdjacentTab(INITIAL_CHAT_TABS_STATE, 1)).toEqual({
        state: INITIAL_CHAT_TABS_STATE,
        activeTab: null,
      });
    });
  });

  describe("closeTab, closeOtherTabs, reopenClosedTab", () => {
    it("activates right neighbor, falls back to left neighbor, handles last tab, and caps closedTabs at 20", () => {
      const createId = makeSeqId();
      let state = openInNewTab(INITIAL_CHAT_TABS_STATE, serverTarget("t-1"), { createId }).state;
      state = openInNewTab(state, serverTarget("t-2"), { createId }).state;
      state = openInNewTab(state, serverTarget("t-3"), { createId }).state;

      // Close inactive tab keeps current active
      const closeInactive = closeTab(state, "tab-1");
      expect(closeInactive.state.activeTabId).toBe("tab-3");
      expect(closeInactive.nextActiveTab?.id).toBe("tab-3");
      expect(closeInactive.state.closedTabs.map((t) => t.id)).toEqual(["tab-1"]);

      // Close active last tab activates left neighbor
      const closeLast = closeTab(closeInactive.state, "tab-3");
      expect(closeLast.nextActiveTab?.id).toBe("tab-2");
      expect(closeLast.state.activeTabId).toBe("tab-2");

      // Re-add tabs to test closing active middle tab -> right neighbor
      state = openInNewTab(closeLast.state, serverTarget("t-4"), { createId }).state;
      state = activateTab(state, "tab-2");
      const closeMiddle = closeTab(state, "tab-2");
      expect(closeMiddle.nextActiveTab?.id).toBe("tab-4");

      // Close final remaining tab -> empty
      const closeFinal = closeTab(closeMiddle.state, "tab-4");
      expect(closeFinal.nextActiveTab).toBeNull();
      expect(closeFinal.state.activeTabId).toBeNull();
      expect(closeFinal.state.tabs).toEqual([]);

      // Verify MAX_CLOSED_CHAT_TABS cap (20)
      let capState = INITIAL_CHAT_TABS_STATE;
      const seq = makeSeqId("cap");
      for (let i = 1; i <= MAX_CLOSED_CHAT_TABS + 5; i += 1) {
        const opened = openInNewTab(capState, serverTarget(`t-${i}`), { createId: seq });
        capState = closeTab(opened.state, opened.tab.id).state;
      }
      expect(capState.closedTabs).toHaveLength(MAX_CLOSED_CHAT_TABS);
      expect(capState.closedTabs[0]?.id).toBe(`cap-${MAX_CLOSED_CHAT_TABS + 5}`);
    });

    it("closes all other tabs and prepends them to closedTabs capped at MAX_CLOSED_CHAT_TABS", () => {
      const createId = makeSeqId();
      let state = openInNewTab(INITIAL_CHAT_TABS_STATE, serverTarget("t-1"), { createId }).state;
      state = openInNewTab(state, serverTarget("t-2"), { createId }).state;
      state = openInNewTab(state, serverTarget("t-3"), { createId }).state;

      const result = closeOtherTabs(state, "tab-2");
      expect(result.nextActiveTab?.id).toBe("tab-2");
      expect(result.state.tabs.map((t) => t.id)).toEqual(["tab-2"]);
      expect(result.state.activeTabId).toBe("tab-2");
      expect(result.state.closedTabs.map((t) => t.id)).toEqual(["tab-1", "tab-3"]);

      const missing = closeOtherTabs(state, "unknown");
      expect(missing.state).toBe(state);
      expect(missing.nextActiveTab?.id).toBe("tab-3");
    });

    it("reopens the most recently closed tab after active tab and avoids open id collisions", () => {
      expect(reopenClosedTab(INITIAL_CHAT_TABS_STATE)).toEqual({
        state: INITIAL_CHAT_TABS_STATE,
        reopenedTab: null,
      });

      const base: ChatTabsState = {
        tabs: [
          { id: "tab-1", target: serverTarget("t-1") },
          { id: "tab-2", target: serverTarget("t-2") },
        ],
        activeTabId: "tab-1",
        closedTabs: [
          { id: "tab-3", target: serverTarget("t-3") },
          { id: "tab-1", target: serverTarget("t-4") },
        ],
      };

      const firstReopen = reopenClosedTab(base, makeSeqId("fresh"));
      expect(firstReopen.reopenedTab).toEqual({ id: "tab-3", target: serverTarget("t-3") });
      expect(firstReopen.state.tabs.map((t) => t.id)).toEqual(["tab-1", "tab-3", "tab-2"]);
      expect(firstReopen.state.activeTabId).toBe("tab-3");

      const collidingReopen = reopenClosedTab(firstReopen.state, makeSeqId("fresh"));
      expect(collidingReopen.reopenedTab).toEqual({
        id: "fresh-1",
        target: serverTarget("t-4"),
      });
      expect(collidingReopen.state.tabs.map((t) => t.id)).toEqual([
        "tab-1",
        "tab-3",
        "fresh-1",
        "tab-2",
      ]);
      expect(collidingReopen.state.closedTabs).toEqual([]);
    });
  });

  describe("promoteDraftInTabs", () => {
    it("rewrites matching draft tabs across open and closed tabs and preserves reference when unmatched", () => {
      const ref: ScopedThreadRef = {
        environmentId: "env-mac" as EnvironmentId,
        threadId: "t-promoted" as ThreadId,
      };
      const initial: ChatTabsState = {
        tabs: [
          { id: "tab-1", target: draftTarget("draft-1") },
          { id: "tab-2", target: draftTarget("draft-1") },
          { id: "tab-3", target: draftTarget("draft-2") },
        ],
        activeTabId: "tab-1",
        closedTabs: [{ id: "tab-4", target: draftTarget("draft-1") }],
      };

      const promoted = promoteDraftInTabs(initial, "draft-1" as DraftId, ref);
      expect(promoted.tabs).toEqual([
        { id: "tab-1", target: { kind: "server", threadRef: ref } },
        { id: "tab-2", target: { kind: "server", threadRef: ref } },
        { id: "tab-3", target: draftTarget("draft-2") },
      ]);
      expect(promoted.closedTabs).toEqual([
        { id: "tab-4", target: { kind: "server", threadRef: ref } },
      ]);

      expect(promoteDraftInTabs(promoted, "draft-999" as DraftId, ref)).toBe(promoted);
    });
  });

  describe("removeTabsForMissingTarget", () => {
    it("removes matching tabs from open and closed lists without adding to closedTabs and picks nearest neighbor", () => {
      const initial: ChatTabsState = {
        tabs: [
          { id: "tab-1", target: serverTarget("t-1") },
          { id: "tab-2", target: serverTarget("t-missing") },
          { id: "tab-3", target: serverTarget("t-missing") },
          { id: "tab-4", target: serverTarget("t-4") },
        ],
        activeTabId: "tab-2",
        closedTabs: [
          { id: "tab-5", target: serverTarget("t-missing") },
          { id: "tab-6", target: serverTarget("t-6") },
        ],
      };

      const removed = removeTabsForMissingTarget(initial, serverTarget("t-missing"));
      expect(removed.removedActive).toBe(true);
      expect(removed.nextActiveTab?.id).toBe("tab-4");
      expect(removed.state.activeTabId).toBe("tab-4");
      expect(removed.state.tabs.map((t) => t.id)).toEqual(["tab-1", "tab-4"]);
      expect(removed.state.closedTabs.map((t) => t.id)).toEqual(["tab-6"]);

      // Removing last active falls back to left neighbor
      const removedRightEnd = removeTabsForMissingTarget(removed.state, serverTarget("t-4"));
      expect(removedRightEnd.removedActive).toBe(true);
      expect(removedRightEnd.nextActiveTab?.id).toBe("tab-1");

      // Removing unmatched target returns same state reference
      const noop = removeTabsForMissingTarget(removedRightEnd.state, serverTarget("t-nope"));
      expect(noop.state).toBe(removedRightEnd.state);
      expect(noop.removedActive).toBe(false);
      expect(noop.nextActiveTab?.id).toBe("tab-1");
    });

    it("keeps active tab when only inactive tabs match the missing target", () => {
      const initial: ChatTabsState = {
        tabs: [
          { id: "tab-1", target: serverTarget("t-1") },
          { id: "tab-2", target: serverTarget("t-missing") },
        ],
        activeTabId: "tab-1",
        closedTabs: [],
      };
      const result = removeTabsForMissingTarget(initial, serverTarget("t-missing"));
      expect(result.removedActive).toBe(false);
      expect(result.nextActiveTab?.id).toBe("tab-1");
      expect(result.state.tabs.map((t) => t.id)).toEqual(["tab-1"]);
    });
  });

  describe("reorderTabs", () => {
    it("moves fromTabId to toTabId index and is a no-op for equal or missing IDs", () => {
      const initial: ChatTabsState = {
        tabs: [
          { id: "tab-1", target: serverTarget("t-1") },
          { id: "tab-2", target: serverTarget("t-2") },
          { id: "tab-3", target: serverTarget("t-3") },
        ],
        activeTabId: "tab-1",
        closedTabs: [],
      };

      const forward = reorderTabs(initial, "tab-1", "tab-3");
      expect(forward.tabs.map((t) => t.id)).toEqual(["tab-2", "tab-3", "tab-1"]);

      const backward = reorderTabs(forward, "tab-1", "tab-2");
      expect(backward.tabs.map((t) => t.id)).toEqual(["tab-1", "tab-2", "tab-3"]);

      expect(reorderTabs(initial, "tab-1", "tab-1")).toBe(initial);
      expect(reorderTabs(initial, "tab-1", "missing")).toBe(initial);
      expect(reorderTabs(initial, "missing", "tab-2")).toBe(initial);
    });
  });

  describe("parsePersistedChatTabsState", () => {
    it("sanitizes invalid entries, deduplicates IDs, repairs activeTabId, and caps closedTabs", () => {
      expect(parsePersistedChatTabsState(null)).toEqual(INITIAL_CHAT_TABS_STATE);
      expect(parsePersistedChatTabsState("bad")).toEqual(INITIAL_CHAT_TABS_STATE);
      expect(parsePersistedChatTabsState([])).toEqual(INITIAL_CHAT_TABS_STATE);

      const manyClosed = Array.from({ length: MAX_CLOSED_CHAT_TABS + 5 }, (_, index) => ({
        id: `closed-${index + 1}`,
        target: serverTarget(`t-closed-${index + 1}`),
      }));

      const parsed = parsePersistedChatTabsState({
        tabs: [
          { id: "", target: serverTarget("t-empty") },
          { id: "tab-1", target: serverTarget("t-1") },
          { id: "tab-1", target: serverTarget("t-dup-id") },
          {
            id: "tab-2",
            target: { kind: "server", threadRef: { environmentId: "", threadId: "t-x" } },
          },
          { id: "tab-3", target: { kind: "draft", draftId: "draft-1" } },
          { id: "tab-4", target: { kind: "unknown" } },
        ],
        activeTabId: "non-existent",
        closedTabs: [{ id: "bad-closed", target: { kind: "draft", draftId: "" } }, ...manyClosed],
      });

      expect(parsed.tabs).toEqual([
        { id: "tab-1", target: serverTarget("t-1") },
        { id: "tab-3", target: draftTarget("draft-1") },
      ]);
      expect(parsed.activeTabId).toBe("tab-1");
      expect(parsed.closedTabs).toHaveLength(MAX_CLOSED_CHAT_TABS);
      expect(parsed.closedTabs[0]?.id).toBe("closed-1");
    });
  });
});

describe("chatTabStore sessionStorage persistence", () => {
  it("persists transitions synchronously and rehydrates on fresh module load", async () => {
    const sessionStorage = createMemorySessionStorage();
    vi.stubGlobal("window", { sessionStorage });

    const mod1 = await import("./chatTabStore");
    const store1 = mod1.useChatTabStore;

    const opened1 = store1.getState().openInNewTab(serverTarget("t-1"));
    const opened2 = store1.getState().openInNewTab(draftTarget("draft-1"));
    expect(store1.getState().tabs).toHaveLength(2);
    expect(store1.getState().activeTabId).toBe(opened2.id);

    const rawSaved = sessionStorage.getItem(mod1.CHAT_TABS_STORAGE_KEY);
    expect(rawSaved).not.toBeNull();
    expect(parsePersistedChatTabsState(JSON.parse(rawSaved!))).toEqual({
      tabs: [opened1, opened2],
      activeTabId: opened2.id,
      closedTabs: [],
    });

    // Fresh module import simulates reload in the same browser window
    vi.resetModules();
    const mod2 = await import("./chatTabStore");
    const store2 = mod2.useChatTabStore;
    expect(store2.getState().tabs).toEqual([opened1, opened2]);
    expect(store2.getState().activeTabId).toBe(opened2.id);

    // Exercise remaining store actions and verify persistence stays in sync
    const duplicated = store2.getState().duplicateTab(opened1.id);
    expect(duplicated).not.toBeNull();
    expect(store2.getState().tabs).toHaveLength(3);

    store2.getState().activateTab(opened1.id);
    expect(store2.getState().activeTabId).toBe(opened1.id);

    const nextAdjacent = store2.getState().activateAdjacentTab(1);
    expect(nextAdjacent?.id).toBe(duplicated!.id);

    const atLast = store2.getState().activateTabAtIndex(2);
    expect(atLast?.id).toBe(opened2.id);

    store2.getState().reorderTabs(opened2.id, opened1.id);
    expect(store2.getState().tabs[0]?.id).toBe(opened2.id);

    const promotedRef: ScopedThreadRef = {
      environmentId: "env-mac" as EnvironmentId,
      threadId: "t-promoted" as ThreadId,
    };
    store2.getState().promoteDraftInTabs("draft-1" as DraftId, promotedRef);
    expect(store2.getState().tabs[0]?.target).toEqual({ kind: "server", threadRef: promotedRef });

    store2.getState().syncActiveTabToRoute(serverTarget("t-synced"));
    expect(store2.getState().tabs[0]?.target).toEqual(serverTarget("t-synced"));

    const afterClose = store2.getState().closeTab(duplicated!.id);
    expect(afterClose?.id).toBe(opened2.id);

    const reopened = store2.getState().reopenClosedTab();
    expect(reopened?.target).toEqual(serverTarget("t-1"));

    const afterCloseOthers = store2.getState().closeOtherTabs(opened2.id);
    expect(afterCloseOthers?.id).toBe(opened2.id);
    expect(store2.getState().tabs).toHaveLength(1);

    const missingResult = store2.getState().removeTabsForMissingTarget(serverTarget("t-synced"));
    expect(missingResult).toEqual({ nextActiveTab: null, removedActive: true });
    expect(store2.getState().tabs).toEqual([]);

    // Verify reset clears persisted tabs
    store2.getState().reset();
    expect(store2.getState().tabs).toEqual([]);
    expect(store2.getState().activeTabId).toBeNull();
    expect(
      parsePersistedChatTabsState(JSON.parse(sessionStorage.getItem(mod2.CHAT_TABS_STORAGE_KEY)!)),
    ).toEqual(INITIAL_CHAT_TABS_STATE);
  });

  it("handles storage errors and corrupted persisted JSON safely", async () => {
    const brokenStorage = createMemorySessionStorage({ throwOnGet: true, throwOnSet: true });
    vi.stubGlobal("window", { sessionStorage: brokenStorage });

    const mod1 = await import("./chatTabStore");
    expect(mod1.useChatTabStore.getState().tabs).toEqual([]);
    expect(() => mod1.useChatTabStore.getState().openInNewTab(serverTarget("t-1"))).not.toThrow();

    vi.resetModules();
    const corruptStorage = createMemorySessionStorage();
    corruptStorage.setItem(mod1.CHAT_TABS_STORAGE_KEY, "{not-valid-json");
    vi.stubGlobal("window", { sessionStorage: corruptStorage });

    const mod2 = await import("./chatTabStore");
    expect(mod2.useChatTabStore.getState().tabs).toEqual([]);
    expect(mod2.useChatTabStore.getState().activeTabId).toBeNull();
  });
});
