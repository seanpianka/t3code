import type { EnvironmentId, ThreadId } from "@t3tools/contracts";

import type { DraftId } from "../../composerDraftStore";
import {
  buildDraftThreadRouteParams,
  buildThreadRouteParams,
  type ThreadRouteTarget,
} from "../../threadRoutes";
import type { ChatTab } from "./chatTab.logic";
import { useChatTabStore } from "./chatTabStore";

export type ThreadRouteNavigate = (
  opts:
    | {
        to: "/$environmentId/$threadId";
        params: { environmentId: EnvironmentId; threadId: ThreadId };
        replace?: boolean;
      }
    | {
        to: "/draft/$draftId";
        params: { draftId: DraftId };
        replace?: boolean;
      }
    | {
        to: "/";
        replace?: boolean;
      },
) => unknown;

export function navigateToThreadRouteTarget(
  navigate: ThreadRouteNavigate,
  target: ThreadRouteTarget,
  options?: { readonly replace?: boolean },
) {
  if (target.kind === "server") {
    return navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(target.threadRef),
      ...(options?.replace !== undefined ? { replace: options.replace } : {}),
    });
  }
  return navigate({
    to: "/draft/$draftId",
    params: buildDraftThreadRouteParams(target.draftId),
    ...(options?.replace !== undefined ? { replace: options.replace } : {}),
  });
}

export function openTargetInNewTabAndNavigate(
  navigate: ThreadRouteNavigate,
  target: ThreadRouteTarget,
  options?: { readonly replace?: boolean },
): ChatTab {
  const tab = useChatTabStore.getState().openInNewTab(target);
  void navigateToThreadRouteTarget(navigate, tab.target, options);
  return tab;
}

export function activateTabAndNavigate(
  navigate: ThreadRouteNavigate,
  tab: ChatTab,
  options?: { readonly replace?: boolean },
): void {
  useChatTabStore.getState().activateTab(tab.id);
  void navigateToThreadRouteTarget(navigate, tab.target, options);
}

export function duplicateActiveTabAndNavigate(
  navigate: ThreadRouteNavigate,
  fallbackTarget: ThreadRouteTarget | null,
) {
  const store = useChatTabStore.getState();
  const nextTab = store.activeTabId
    ? (store.duplicateTab(store.activeTabId) ??
      (fallbackTarget ? store.openInNewTab(fallbackTarget) : null))
    : fallbackTarget
      ? store.openInNewTab(fallbackTarget)
      : null;
  if (!nextTab) {
    return;
  }
  return navigateToThreadRouteTarget(navigate, nextTab.target);
}

export function closeTabAndNavigate(navigate: ThreadRouteNavigate, tabId: string) {
  const store = useChatTabStore.getState();
  const wasActive = store.activeTabId === tabId;
  const nextActiveTab = store.closeTab(tabId);
  if (!wasActive) {
    return;
  }
  if (nextActiveTab) {
    return navigateToThreadRouteTarget(navigate, nextActiveTab.target);
  }
  return navigate({ to: "/" });
}

export function closeActiveTabAndNavigate(navigate: ThreadRouteNavigate) {
  const store = useChatTabStore.getState();
  const targetTabId = store.activeTabId ?? store.tabs[0]?.id ?? null;
  if (targetTabId === null) {
    return;
  }
  const nextActiveTab = store.closeTab(targetTabId);
  if (nextActiveTab) {
    return navigateToThreadRouteTarget(navigate, nextActiveTab.target);
  }
  return navigate({ to: "/" });
}
