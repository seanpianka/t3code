import type { EnvironmentId } from "@t3tools/contracts";
import { create } from "zustand";

import type { CatchUpMode, CatchUpWindow } from "./catchUpQueue.logic";

const DISMISSED_STORAGE_KEY = "t3code:catch-up-dismissed:v1";
const MAX_DISMISSED_ENTRIES = 500;

function loadDismissedMap(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") next[key] = value;
    }
    return next;
  } catch {
    return {};
  }
}

function saveDismissedMap(map: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(map);
    const bounded =
      entries.length <= MAX_DISMISSED_ENTRIES
        ? map
        : Object.fromEntries(
            entries
              .toSorted((left, right) => Date.parse(right[1]) - Date.parse(left[1]))
              .slice(0, MAX_DISMISSED_ENTRIES),
          );
    window.localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(bounded));
  } catch {}
}

interface CatchUpStoreState {
  open: boolean;
  mode: CatchUpMode;
  timeWindow: CatchUpWindow;
  environmentId: EnvironmentId | "all";
  showDismissed: boolean;
  dismissedByThreadKey: Record<string, string>;
  setOpen: (open: boolean) => void;
  openCatchUp: (options?: { mode?: CatchUpMode; timeWindow?: CatchUpWindow }) => void;
  closeCatchUp: () => void;
  toggleCatchUp: () => void;
  setMode: (mode: CatchUpMode) => void;
  setTimeWindow: (timeWindow: CatchUpWindow) => void;
  setEnvironmentId: (environmentId: EnvironmentId | "all") => void;
  setShowDismissed: (showDismissed: boolean) => void;
  dismissThread: (key: string, watermarkIso: string) => void;
  undismissThread: (key: string) => void;
  clearDismissed: () => void;
}

export const useCatchUpStore = create<CatchUpStoreState>((set) => ({
  open: false,
  mode: "unread",
  timeWindow: "all",
  environmentId: "all",
  showDismissed: false,
  dismissedByThreadKey: loadDismissedMap(),
  setOpen: (open) => set({ open }),
  openCatchUp: (options) =>
    set((state) => ({
      open: true,
      mode: options?.mode ?? state.mode,
      timeWindow: options?.timeWindow ?? state.timeWindow,
    })),
  closeCatchUp: () => set({ open: false }),
  toggleCatchUp: () => set((state) => ({ open: !state.open })),
  setMode: (mode) =>
    set((state) => ({
      mode,
      timeWindow: mode === "recent" && state.timeWindow === "all" ? "1h" : state.timeWindow,
    })),
  setTimeWindow: (timeWindow) => set({ timeWindow }),
  setEnvironmentId: (environmentId) => set({ environmentId }),
  setShowDismissed: (showDismissed) => set({ showDismissed }),
  dismissThread: (key, watermarkIso) =>
    set((state) => {
      const next = { ...state.dismissedByThreadKey, [key]: watermarkIso };
      saveDismissedMap(next);
      return { dismissedByThreadKey: next };
    }),
  undismissThread: (key) =>
    set((state) => {
      if (!(key in state.dismissedByThreadKey)) return state;
      const { [key]: _removed, ...rest } = state.dismissedByThreadKey;
      saveDismissedMap(rest);
      return { dismissedByThreadKey: rest };
    }),
  clearDismissed: () => {
    saveDismissedMap({});
    set({ dismissedByThreadKey: {}, showDismissed: false });
  },
}));
