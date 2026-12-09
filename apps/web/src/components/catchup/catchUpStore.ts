import type { EnvironmentId } from "@t3tools/contracts";
import { create } from "zustand";

import type { CatchUpMode, CatchUpWindow } from "./catchUpQueue.logic";

export type CatchUpDockPlacement = "right" | "left";
export type CatchUpProjectScope = "follow-sidebar" | "all";

export const CATCH_UP_RIGHT_PANE_MIN_WIDTH = 320;
export const CATCH_UP_RIGHT_PANE_MAX_WIDTH = 560;
export const CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH = 380;

const DISMISSED_STORAGE_KEY = "t3code:catch-up-dismissed:v1";
const DOCK_PLACEMENT_STORAGE_KEY = "t3code:catch-up-dock:v1";
const RIGHT_PANE_WIDTH_STORAGE_KEY = "t3code:catch-up-right-width:v1";
const PROJECT_SCOPE_STORAGE_KEY = "t3code:catch-up-project-scope:v1";
const MAX_DISMISSED_ENTRIES = 500;

export function clampCatchUpRightPaneWidth(width: number): number {
  if (!Number.isFinite(width)) return CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH;
  return Math.min(
    CATCH_UP_RIGHT_PANE_MAX_WIDTH,
    Math.max(CATCH_UP_RIGHT_PANE_MIN_WIDTH, Math.round(width)),
  );
}

function loadDockPlacement(): CatchUpDockPlacement {
  if (typeof window === "undefined") return "right";
  try {
    const raw = window.localStorage.getItem(DOCK_PLACEMENT_STORAGE_KEY);
    return raw === "left" || raw === "right" ? raw : "right";
  } catch {
    return "right";
  }
}

function saveDockPlacement(dockPlacement: CatchUpDockPlacement): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DOCK_PLACEMENT_STORAGE_KEY, dockPlacement);
  } catch {}
}

function loadRightPaneWidth(): number {
  if (typeof window === "undefined") return CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH;
  try {
    const raw = window.localStorage.getItem(RIGHT_PANE_WIDTH_STORAGE_KEY);
    if (!raw || raw.trim().length === 0) return CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH;
    return clampCatchUpRightPaneWidth(Number(raw));
  } catch {
    return CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH;
  }
}

function saveRightPaneWidth(width: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RIGHT_PANE_WIDTH_STORAGE_KEY, String(width));
  } catch {}
}

function loadProjectScope(): CatchUpProjectScope {
  if (typeof window === "undefined") return "follow-sidebar";
  try {
    const raw = window.localStorage.getItem(PROJECT_SCOPE_STORAGE_KEY);
    return raw === "follow-sidebar" || raw === "all" ? raw : "follow-sidebar";
  } catch {
    return "follow-sidebar";
  }
}

function saveProjectScope(projectScope: CatchUpProjectScope): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROJECT_SCOPE_STORAGE_KEY, projectScope);
  } catch {}
}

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
  dockPlacement: CatchUpDockPlacement;
  rightPaneWidth: number;
  projectScope: CatchUpProjectScope;
  setOpen: (open: boolean) => void;
  openCatchUp: (options?: { mode?: CatchUpMode; timeWindow?: CatchUpWindow }) => void;
  closeCatchUp: () => void;
  toggleCatchUp: () => void;
  setMode: (mode: CatchUpMode) => void;
  setTimeWindow: (timeWindow: CatchUpWindow) => void;
  setEnvironmentId: (environmentId: EnvironmentId | "all") => void;
  setShowDismissed: (showDismissed: boolean) => void;
  setDockPlacement: (dockPlacement: CatchUpDockPlacement) => void;
  toggleDockPlacement: () => void;
  setRightPaneWidth: (width: number) => void;
  setProjectScope: (projectScope: CatchUpProjectScope) => void;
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
  dockPlacement: loadDockPlacement(),
  rightPaneWidth: loadRightPaneWidth(),
  projectScope: loadProjectScope(),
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
  setDockPlacement: (dockPlacement) => {
    saveDockPlacement(dockPlacement);
    set({ dockPlacement });
  },
  toggleDockPlacement: () =>
    set((state) => {
      const next: CatchUpDockPlacement = state.dockPlacement === "right" ? "left" : "right";
      saveDockPlacement(next);
      return { dockPlacement: next };
    }),
  setRightPaneWidth: (width) => {
    const clamped = clampCatchUpRightPaneWidth(width);
    saveRightPaneWidth(clamped);
    set({ rightPaneWidth: clamped });
  },
  setProjectScope: (projectScope) => {
    saveProjectScope(projectScope);
    set({ projectScope });
  },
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
