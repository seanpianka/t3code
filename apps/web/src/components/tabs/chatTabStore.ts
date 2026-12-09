import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";

import type { DraftId } from "../../composerDraftStore";
import type { ThreadRouteTarget } from "../../threadRoutes";
import {
  INITIAL_CHAT_TABS_STATE,
  activateAdjacentTab as activateAdjacentTabTransition,
  activateTab as activateTabTransition,
  activateTabAtIndex as activateTabAtIndexTransition,
  closeOtherTabs as closeOtherTabsTransition,
  closeTab as closeTabTransition,
  duplicateTab as duplicateTabTransition,
  openInNewTab as openInNewTabTransition,
  parsePersistedChatTabsState,
  promoteDraftInTabs as promoteDraftInTabsTransition,
  removeTabsForMissingTarget as removeTabsForMissingTargetTransition,
  reopenClosedTab as reopenClosedTabTransition,
  reorderTabs as reorderTabsTransition,
  syncActiveTabToRoute as syncActiveTabToRouteTransition,
  type ChatTab,
  type ChatTabsState,
} from "./chatTab.logic";

export const CHAT_TABS_STORAGE_KEY = "t3code:chat-tabs:v1";

function loadPersistedChatTabsState(): ChatTabsState {
  if (typeof window === "undefined") {
    return INITIAL_CHAT_TABS_STATE;
  }
  try {
    const raw = window.sessionStorage.getItem(CHAT_TABS_STORAGE_KEY);
    if (!raw) {
      return INITIAL_CHAT_TABS_STATE;
    }
    return parsePersistedChatTabsState(JSON.parse(raw));
  } catch {
    return INITIAL_CHAT_TABS_STATE;
  }
}

function persistChatTabsState(state: ChatTabsState): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(CHAT_TABS_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

function snapshotState(state: ChatTabsState): ChatTabsState {
  return {
    tabs: state.tabs,
    activeTabId: state.activeTabId,
    closedTabs: state.closedTabs,
  };
}

export interface ChatTabStoreState extends ChatTabsState {
  readonly syncActiveTabToRoute: (target: ThreadRouteTarget) => void;
  readonly openInNewTab: (
    target: ThreadRouteTarget,
    options?: {
      readonly activate?: boolean;
      readonly createId?: () => string;
    },
  ) => ChatTab;
  readonly duplicateTab: (tabId: string) => ChatTab | null;
  readonly activateTab: (tabId: string) => void;
  readonly activateAdjacentTab: (direction: -1 | 1) => ChatTab | null;
  readonly activateTabAtIndex: (index: number) => ChatTab | null;
  readonly closeTab: (tabId: string) => ChatTab | null;
  readonly closeOtherTabs: (tabId: string) => ChatTab | null;
  readonly reopenClosedTab: () => ChatTab | null;
  readonly promoteDraftInTabs: (draftId: DraftId, threadRef: ScopedThreadRef) => void;
  readonly removeTabsForMissingTarget: (target: ThreadRouteTarget) => {
    readonly nextActiveTab: ChatTab | null;
    readonly removedActive: boolean;
  };
  readonly reorderTabs: (fromTabId: string, toTabId: string) => void;
  readonly reset: () => void;
}

export const useChatTabStore = create<ChatTabStoreState>((set, get) => {
  const commit = (prev: ChatTabsState, next: ChatTabsState): void => {
    if (next === prev) {
      return;
    }
    persistChatTabsState(next);
    set(next);
  };

  return {
    ...loadPersistedChatTabsState(),
    syncActiveTabToRoute: (target) => {
      const prev = snapshotState(get());
      commit(prev, syncActiveTabToRouteTransition(prev, target));
    },
    openInNewTab: (target, options) => {
      const prev = snapshotState(get());
      const result = openInNewTabTransition(prev, target, options);
      commit(prev, result.state);
      return result.tab;
    },
    duplicateTab: (tabId) => {
      const prev = snapshotState(get());
      const result = duplicateTabTransition(prev, tabId);
      commit(prev, result.state);
      return result.tab;
    },
    activateTab: (tabId) => {
      const prev = snapshotState(get());
      commit(prev, activateTabTransition(prev, tabId));
    },
    activateAdjacentTab: (direction) => {
      const prev = snapshotState(get());
      const result = activateAdjacentTabTransition(prev, direction);
      commit(prev, result.state);
      return result.activeTab;
    },
    activateTabAtIndex: (index) => {
      const prev = snapshotState(get());
      const result = activateTabAtIndexTransition(prev, index);
      commit(prev, result.state);
      return result.activeTab;
    },
    closeTab: (tabId) => {
      const prev = snapshotState(get());
      const result = closeTabTransition(prev, tabId);
      commit(prev, result.state);
      return result.nextActiveTab;
    },
    closeOtherTabs: (tabId) => {
      const prev = snapshotState(get());
      const result = closeOtherTabsTransition(prev, tabId);
      commit(prev, result.state);
      return result.nextActiveTab;
    },
    reopenClosedTab: () => {
      const prev = snapshotState(get());
      const result = reopenClosedTabTransition(prev);
      commit(prev, result.state);
      return result.reopenedTab;
    },
    promoteDraftInTabs: (draftId, threadRef) => {
      const prev = snapshotState(get());
      commit(prev, promoteDraftInTabsTransition(prev, draftId, threadRef));
    },
    removeTabsForMissingTarget: (target) => {
      const prev = snapshotState(get());
      const result = removeTabsForMissingTargetTransition(prev, target);
      commit(prev, result.state);
      return {
        nextActiveTab: result.nextActiveTab,
        removedActive: result.removedActive,
      };
    },
    reorderTabs: (fromTabId, toTabId) => {
      const prev = snapshotState(get());
      commit(prev, reorderTabsTransition(prev, fromTabId, toTabId));
    },
    reset: () => {
      persistChatTabsState(INITIAL_CHAT_TABS_STATE);
      set(INITIAL_CHAT_TABS_STATE);
    },
  };
});
