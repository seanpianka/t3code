import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import * as Hex from "effect/encoding/Hex";

import type { DraftId } from "../../composerDraftStore";
import type { ThreadRouteTarget } from "../../threadRoutes";

export interface ChatTab {
  readonly id: string;
  readonly target: ThreadRouteTarget;
}

export interface ChatTabsState {
  readonly tabs: readonly ChatTab[];
  readonly activeTabId: string | null;
  readonly closedTabs: readonly ChatTab[];
}

export const MAX_CLOSED_CHAT_TABS = 20;

export const INITIAL_CHAT_TABS_STATE: ChatTabsState = {
  tabs: [],
  activeTabId: null,
  closedTabs: [],
};

let fallbackTabIdCounter = 0;

export function threadRouteTargetsEqual(
  left: ThreadRouteTarget,
  right: ThreadRouteTarget,
): boolean {
  if (left.kind !== right.kind) {
    return false;
  }
  if (left.kind === "server" && right.kind === "server") {
    return (
      left.threadRef.environmentId === right.threadRef.environmentId &&
      left.threadRef.threadId === right.threadRef.threadId
    );
  }
  return left.kind === "draft" && right.kind === "draft" && left.draftId === right.draftId;
}

export function createChatTabId(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.getRandomValues === "function"
  ) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Hex.encode(bytes);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  fallbackTabIdCounter += 1;
  return `tab-${Date.now()}-${fallbackTabIdCounter}`;
}

export function syncActiveTabToRoute(
  state: ChatTabsState,
  target: ThreadRouteTarget,
  createId: () => string = createChatTabId,
): ChatTabsState {
  if (state.tabs.length === 0) {
    const tab: ChatTab = { id: createId(), target };
    return {
      ...state,
      tabs: [tab],
      activeTabId: tab.id,
    };
  }

  const foundIndex =
    state.activeTabId === null ? -1 : state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  const resolvedIndex = foundIndex === -1 ? 0 : foundIndex;
  const activeTab = state.tabs[resolvedIndex]!;

  if (threadRouteTargetsEqual(activeTab.target, target)) {
    if (state.activeTabId === activeTab.id) {
      return state;
    }
    return {
      ...state,
      activeTabId: activeTab.id,
    };
  }

  const nextTabs = state.tabs.map((tab, index) =>
    index === resolvedIndex ? { ...tab, target } : tab,
  );
  return {
    ...state,
    tabs: nextTabs,
    activeTabId: activeTab.id,
  };
}

export function openInNewTab(
  state: ChatTabsState,
  target: ThreadRouteTarget,
  options?: {
    readonly activate?: boolean;
    readonly createId?: () => string;
  },
): { readonly state: ChatTabsState; readonly tab: ChatTab } {
  const createId = options?.createId ?? createChatTabId;
  const activate = options?.activate !== false;
  const tab: ChatTab = { id: createId(), target };

  const activeIndex =
    state.activeTabId === null
      ? -1
      : state.tabs.findIndex((entry) => entry.id === state.activeTabId);
  const insertIndex = activeIndex === -1 ? state.tabs.length : activeIndex + 1;
  const nextTabs = [...state.tabs.slice(0, insertIndex), tab, ...state.tabs.slice(insertIndex)];
  const nextActiveTabId =
    activate || state.activeTabId === null || activeIndex === -1 ? tab.id : state.activeTabId;

  return {
    state: {
      ...state,
      tabs: nextTabs,
      activeTabId: nextActiveTabId,
    },
    tab,
  };
}

export function duplicateTab(
  state: ChatTabsState,
  tabId: string,
  createId: () => string = createChatTabId,
): { readonly state: ChatTabsState; readonly tab: ChatTab | null } {
  const sourceIndex = state.tabs.findIndex((entry) => entry.id === tabId);
  if (sourceIndex === -1) {
    return { state, tab: null };
  }
  const source = state.tabs[sourceIndex]!;
  const tab: ChatTab = { id: createId(), target: source.target };
  const nextTabs = [
    ...state.tabs.slice(0, sourceIndex + 1),
    tab,
    ...state.tabs.slice(sourceIndex + 1),
  ];

  return {
    state: {
      ...state,
      tabs: nextTabs,
      activeTabId: tab.id,
    },
    tab,
  };
}

export function activateTab(state: ChatTabsState, tabId: string): ChatTabsState {
  const exists = state.tabs.some((tab) => tab.id === tabId);
  if (!exists || state.activeTabId === tabId) {
    return state;
  }
  return {
    ...state,
    activeTabId: tabId,
  };
}

export function activateAdjacentTab(
  state: ChatTabsState,
  direction: -1 | 1,
): { readonly state: ChatTabsState; readonly activeTab: ChatTab | null } {
  if (state.tabs.length === 0) {
    return { state, activeTab: null };
  }
  const currentIndex =
    state.activeTabId === null ? -1 : state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  const baseIndex = currentIndex === -1 ? 0 : currentIndex;
  const nextIndex = (baseIndex + direction + state.tabs.length) % state.tabs.length;
  const activeTab = state.tabs[nextIndex]!;
  if (state.activeTabId === activeTab.id) {
    return { state, activeTab };
  }
  return {
    state: {
      ...state,
      activeTabId: activeTab.id,
    },
    activeTab,
  };
}

export function activateTabAtIndex(
  state: ChatTabsState,
  index: number,
): { readonly state: ChatTabsState; readonly activeTab: ChatTab | null } {
  if (!Number.isInteger(index) || index < 0 || index >= state.tabs.length) {
    return { state, activeTab: null };
  }
  const activeTab = state.tabs[index]!;
  if (state.activeTabId === activeTab.id) {
    return { state, activeTab };
  }
  return {
    state: {
      ...state,
      activeTabId: activeTab.id,
    },
    activeTab,
  };
}

export function closeTab(
  state: ChatTabsState,
  tabId: string,
): { readonly state: ChatTabsState; readonly nextActiveTab: ChatTab | null } {
  const index = state.tabs.findIndex((tab) => tab.id === tabId);
  if (index === -1) {
    const currentActive = state.tabs.find((tab) => tab.id === state.activeTabId) ?? null;
    return { state, nextActiveTab: currentActive };
  }

  const closed = state.tabs[index]!;
  const nextTabs = [...state.tabs.slice(0, index), ...state.tabs.slice(index + 1)];
  const nextClosedTabs = [closed, ...state.closedTabs].slice(0, MAX_CLOSED_CHAT_TABS);

  let nextActiveTab: ChatTab | null;
  if (state.activeTabId === tabId) {
    nextActiveTab = nextTabs[index] ?? nextTabs[index - 1] ?? null;
  } else {
    nextActiveTab = nextTabs.find((tab) => tab.id === state.activeTabId) ?? nextTabs[0] ?? null;
  }

  return {
    state: {
      tabs: nextTabs,
      activeTabId: nextActiveTab?.id ?? null,
      closedTabs: nextClosedTabs,
    },
    nextActiveTab,
  };
}

export function closeOtherTabs(
  state: ChatTabsState,
  tabId: string,
): { readonly state: ChatTabsState; readonly nextActiveTab: ChatTab | null } {
  const keepTab = state.tabs.find((tab) => tab.id === tabId);
  if (!keepTab) {
    const currentActive = state.tabs.find((tab) => tab.id === state.activeTabId) ?? null;
    return { state, nextActiveTab: currentActive };
  }

  const removed = state.tabs.filter((tab) => tab.id !== tabId);
  if (removed.length === 0) {
    if (state.activeTabId === keepTab.id) {
      return { state, nextActiveTab: keepTab };
    }
    return {
      state: { ...state, activeTabId: keepTab.id },
      nextActiveTab: keepTab,
    };
  }

  const nextClosedTabs = [...removed, ...state.closedTabs].slice(0, MAX_CLOSED_CHAT_TABS);
  return {
    state: {
      tabs: [keepTab],
      activeTabId: keepTab.id,
      closedTabs: nextClosedTabs,
    },
    nextActiveTab: keepTab,
  };
}

export function reopenClosedTab(
  state: ChatTabsState,
  createId: () => string = createChatTabId,
): { readonly state: ChatTabsState; readonly reopenedTab: ChatTab | null } {
  const candidate = state.closedTabs[0];
  if (!candidate) {
    return { state, reopenedTab: null };
  }

  const restClosed = state.closedTabs.slice(1);
  const hasIdCollision = state.tabs.some((tab) => tab.id === candidate.id);
  const reopenedTab: ChatTab = hasIdCollision ? { ...candidate, id: createId() } : candidate;

  const activeIndex =
    state.activeTabId === null ? -1 : state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  const insertIndex = activeIndex === -1 ? state.tabs.length : activeIndex + 1;
  const nextTabs = [
    ...state.tabs.slice(0, insertIndex),
    reopenedTab,
    ...state.tabs.slice(insertIndex),
  ];

  return {
    state: {
      tabs: nextTabs,
      activeTabId: reopenedTab.id,
      closedTabs: restClosed,
    },
    reopenedTab,
  };
}

export function promoteDraftInTabs(
  state: ChatTabsState,
  draftId: DraftId,
  threadRef: ScopedThreadRef,
): ChatTabsState {
  let changed = false;
  const promote = (tab: ChatTab): ChatTab => {
    if (tab.target.kind === "draft" && tab.target.draftId === draftId) {
      changed = true;
      return {
        ...tab,
        target: {
          kind: "server",
          threadRef,
        },
      };
    }
    return tab;
  };

  const nextTabs = state.tabs.map(promote);
  const nextClosedTabs = state.closedTabs.map(promote);
  if (!changed) {
    return state;
  }

  return {
    ...state,
    tabs: nextTabs,
    closedTabs: nextClosedTabs,
  };
}

export function removeTabsForMissingTarget(
  state: ChatTabsState,
  target: ThreadRouteTarget,
): {
  readonly state: ChatTabsState;
  readonly nextActiveTab: ChatTab | null;
  readonly removedActive: boolean;
} {
  const activeIndex =
    state.activeTabId === null ? -1 : state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  const activeTab = activeIndex === -1 ? null : state.tabs[activeIndex]!;

  const nextTabs: ChatTab[] = [];
  let survivingBeforeActive = 0;
  let removedAnyOpen = false;
  for (let index = 0; index < state.tabs.length; index += 1) {
    const tab = state.tabs[index]!;
    if (threadRouteTargetsEqual(tab.target, target)) {
      removedAnyOpen = true;
      continue;
    }
    if (activeIndex !== -1 && index < activeIndex) {
      survivingBeforeActive += 1;
    }
    nextTabs.push(tab);
  }

  const nextClosedTabs = state.closedTabs.filter(
    (tab) => !threadRouteTargetsEqual(tab.target, target),
  );
  const removedAnyClosed = nextClosedTabs.length !== state.closedTabs.length;

  if (!removedAnyOpen && !removedAnyClosed) {
    return {
      state,
      nextActiveTab: activeTab,
      removedActive: false,
    };
  }

  const removedActive = activeTab !== null && threadRouteTargetsEqual(activeTab.target, target);
  let nextActiveTab: ChatTab | null;
  if (removedActive) {
    nextActiveTab = nextTabs[survivingBeforeActive] ?? nextTabs[survivingBeforeActive - 1] ?? null;
  } else {
    nextActiveTab = nextTabs.find((tab) => tab.id === state.activeTabId) ?? nextTabs[0] ?? null;
  }

  return {
    state: {
      tabs: nextTabs,
      activeTabId: nextActiveTab?.id ?? null,
      closedTabs: nextClosedTabs,
    },
    nextActiveTab,
    removedActive,
  };
}

export function reorderTabs(
  state: ChatTabsState,
  fromTabId: string,
  toTabId: string,
): ChatTabsState {
  if (fromTabId === toTabId) {
    return state;
  }
  const fromIndex = state.tabs.findIndex((tab) => tab.id === fromTabId);
  const toIndex = state.tabs.findIndex((tab) => tab.id === toTabId);
  if (fromIndex === -1 || toIndex === -1) {
    return state;
  }

  const nextTabs = [...state.tabs];
  const [moved] = nextTabs.splice(fromIndex, 1);
  nextTabs.splice(toIndex, 0, moved!);

  return {
    ...state,
    tabs: nextTabs,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parsePersistedTarget(raw: unknown): ThreadRouteTarget | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  if (raw.kind === "server") {
    if (!isPlainRecord(raw.threadRef)) {
      return null;
    }
    const { environmentId, threadId } = raw.threadRef;
    if (!isNonEmptyString(environmentId) || !isNonEmptyString(threadId)) {
      return null;
    }
    return {
      kind: "server",
      threadRef: scopeThreadRef(environmentId as EnvironmentId, threadId as ThreadId),
    };
  }
  if (raw.kind === "draft") {
    if (!isNonEmptyString(raw.draftId)) {
      return null;
    }
    return {
      kind: "draft",
      draftId: raw.draftId as DraftId,
    };
  }
  return null;
}

function parsePersistedTabList(raw: unknown, maxCount?: number): ChatTab[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seenIds = new Set<string>();
  const tabs: ChatTab[] = [];
  for (const entry of raw) {
    if (maxCount !== undefined && tabs.length >= maxCount) {
      break;
    }
    if (!isPlainRecord(entry)) {
      continue;
    }
    if (!isNonEmptyString(entry.id) || seenIds.has(entry.id)) {
      continue;
    }
    const target = parsePersistedTarget(entry.target);
    if (target === null) {
      continue;
    }
    seenIds.add(entry.id);
    tabs.push({ id: entry.id, target });
  }
  return tabs;
}

export function parsePersistedChatTabsState(raw: unknown): ChatTabsState {
  if (!isPlainRecord(raw)) {
    return INITIAL_CHAT_TABS_STATE;
  }

  const tabs = parsePersistedTabList(raw.tabs);
  const closedTabs = parsePersistedTabList(raw.closedTabs, MAX_CLOSED_CHAT_TABS);
  const activeTabId =
    isNonEmptyString(raw.activeTabId) && tabs.some((tab) => tab.id === raw.activeTabId)
      ? raw.activeTabId
      : (tabs[0]?.id ?? null);

  if (tabs.length === 0 && closedTabs.length === 0 && activeTabId === null) {
    return INITIAL_CHAT_TABS_STATE;
  }

  return {
    tabs,
    activeTabId,
    closedTabs,
  };
}
