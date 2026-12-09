import { useSyncExternalStore } from "react";

export type HistoryDirection = "back" | "forward";

function getNavigationApi(): Navigation | null {
  if (typeof window === "undefined") {
    return null;
  }
  const nav = (window as Window & { readonly navigation?: Navigation }).navigation;
  return nav && typeof nav.addEventListener === "function" ? nav : null;
}

export function hasNavigationHistoryApi(): boolean {
  return getNavigationApi() !== null;
}

function subscribeToNavigationHistory(onChange: () => void): () => void {
  const nav = getNavigationApi();
  if (!nav) {
    return () => {};
  }
  nav.addEventListener("currententrychange", onChange);
  return () => nav.removeEventListener("currententrychange", onChange);
}

export function canNavigateHistory(direction: HistoryDirection): boolean {
  const nav = getNavigationApi();
  if (!nav) {
    return false;
  }
  return direction === "back" ? nav.canGoBack : nav.canGoForward;
}

export function navigateHistory(direction: HistoryDirection) {
  if (direction === "back") window.history.back();
  else window.history.forward();
}

/** Requires the Navigation API (Chromium / Electron); returns false elsewhere. */
export function useCanNavigateHistory(direction: HistoryDirection): boolean {
  return useSyncExternalStore(subscribeToNavigationHistory, () => canNavigateHistory(direction));
}
