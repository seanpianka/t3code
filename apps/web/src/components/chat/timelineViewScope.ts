import { createContext } from "react";

/** Scopes per-thread timeline scroll/follow memory to the active chat tab without editing ChatView. */
export const TimelineViewScopeContext = createContext("");

export function scopeTimelineKey(scope: string, key: string): string {
  return scope ? `${scope}:${key}` : key;
}
