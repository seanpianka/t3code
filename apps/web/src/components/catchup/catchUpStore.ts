import type { EnvironmentId } from "@t3tools/contracts";
import { create } from "zustand";

import type { CatchUpFilterChip, CatchUpView, CatchUpWindow } from "./catchUpQueue.logic";

export type CatchUpDockPlacement = "right" | "left";
type CatchUpLeftShelfMode = "full" | "split";
type CatchUpProjectScope = "follow-sidebar" | "all";
export type CatchUpSectionId = "approvals" | "input" | "feed";

const DEFAULT_COLLAPSED_SECTIONS: Readonly<Record<CatchUpSectionId, boolean>> = {
  approvals: false,
  input: false,
  feed: false,
};

export const CATCH_UP_RIGHT_PANE_MIN_WIDTH = 320;
export const CATCH_UP_RIGHT_PANE_MAX_WIDTH = 560;
export const CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH = 420;

export const CATCH_UP_LEFT_SHELF_MIN_HEIGHT_PERCENT = 20;
export const CATCH_UP_LEFT_SHELF_MAX_HEIGHT_PERCENT = 85;
export const CATCH_UP_LEFT_SHELF_DEFAULT_HEIGHT_PERCENT = 50;

const DISMISSED_STORAGE_KEY = "t3code:catch-up-dismissed:v1";
const DOCK_PLACEMENT_STORAGE_KEY = "t3code:catch-up-dock:v1";
const LEFT_SHELF_MODE_STORAGE_KEY = "t3code:catch-up-left-mode:v1";
const LEFT_SHELF_HEIGHT_STORAGE_KEY = "t3code:catch-up-left-height:v1";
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

export function clampCatchUpLeftShelfHeightPercent(percent: number): number {
  if (!Number.isFinite(percent)) return CATCH_UP_LEFT_SHELF_DEFAULT_HEIGHT_PERCENT;
  return Math.min(
    CATCH_UP_LEFT_SHELF_MAX_HEIGHT_PERCENT,
    Math.max(CATCH_UP_LEFT_SHELF_MIN_HEIGHT_PERCENT, Math.round(percent)),
  );
}

function readStorageItem(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorageItem(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {}
}

function loadDockPlacement(): CatchUpDockPlacement {
  const raw = readStorageItem(DOCK_PLACEMENT_STORAGE_KEY);
  return raw === "left" || raw === "right" ? raw : "right";
}

function saveDockPlacement(dockPlacement: CatchUpDockPlacement): void {
  writeStorageItem(DOCK_PLACEMENT_STORAGE_KEY, dockPlacement);
}

function loadLeftShelfMode(): CatchUpLeftShelfMode {
  const raw = readStorageItem(LEFT_SHELF_MODE_STORAGE_KEY);
  return raw === "full" || raw === "split" ? raw : "full";
}

function saveLeftShelfMode(mode: CatchUpLeftShelfMode): void {
  writeStorageItem(LEFT_SHELF_MODE_STORAGE_KEY, mode);
}

function loadLeftShelfHeightPercent(): number {
  const raw = readStorageItem(LEFT_SHELF_HEIGHT_STORAGE_KEY);
  if (!raw || raw.trim().length === 0) return CATCH_UP_LEFT_SHELF_DEFAULT_HEIGHT_PERCENT;
  return clampCatchUpLeftShelfHeightPercent(Number(raw));
}

function saveLeftShelfHeightPercent(percent: number): void {
  writeStorageItem(LEFT_SHELF_HEIGHT_STORAGE_KEY, String(percent));
}

function loadRightPaneWidth(): number {
  const raw = readStorageItem(RIGHT_PANE_WIDTH_STORAGE_KEY);
  if (!raw || raw.trim().length === 0) return CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH;
  return clampCatchUpRightPaneWidth(Number(raw));
}

function saveRightPaneWidth(width: number): void {
  writeStorageItem(RIGHT_PANE_WIDTH_STORAGE_KEY, String(width));
}

function loadProjectScope(): CatchUpProjectScope {
  const raw = readStorageItem(PROJECT_SCOPE_STORAGE_KEY);
  return raw === "follow-sidebar" || raw === "all" ? raw : "follow-sidebar";
}

function saveProjectScope(projectScope: CatchUpProjectScope): void {
  writeStorageItem(PROJECT_SCOPE_STORAGE_KEY, projectScope);
}

function loadDismissedMap(): Record<string, string> {
  const raw = readStorageItem(DISMISSED_STORAGE_KEY);
  if (!raw) return {};
  try {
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
  const entries = Object.entries(map);
  const bounded =
    entries.length <= MAX_DISMISSED_ENTRIES
      ? map
      : Object.fromEntries(
          entries
            .toSorted((left, right) => Date.parse(right[1]) - Date.parse(left[1]))
            .slice(0, MAX_DISMISSED_ENTRIES),
        );
  writeStorageItem(DISMISSED_STORAGE_KEY, JSON.stringify(bounded));
}

interface CatchUpStoreState {
  open: boolean;
  view: CatchUpView;
  activeFilters: ReadonlyArray<CatchUpFilterChip>;
  collapsedSections: Readonly<Record<CatchUpSectionId, boolean>>;
  timeWindow: CatchUpWindow;
  environmentId: EnvironmentId | "all";
  showDismissed: boolean;
  dismissedByThreadKey: Record<string, string>;
  dockPlacement: CatchUpDockPlacement;
  leftShelfMode: CatchUpLeftShelfMode;
  leftShelfHeightPercent: number;
  rightPaneWidth: number;
  projectScope: CatchUpProjectScope;
  setOpen: (open: boolean) => void;
  openCatchUp: (options?: {
    view?: CatchUpView;
    filters?: ReadonlyArray<CatchUpFilterChip>;
    timeWindow?: CatchUpWindow;
  }) => void;
  closeCatchUp: () => void;
  toggleCatchUp: () => void;
  setView: (view: CatchUpView) => void;
  toggleRecentView: () => void;
  toggleFilter: (filter: CatchUpFilterChip) => void;
  setActiveFilters: (filters: ReadonlyArray<CatchUpFilterChip>) => void;
  clearFilters: () => void;
  toggleSectionCollapsed: (section: CatchUpSectionId) => void;
  setSectionCollapsed: (section: CatchUpSectionId, collapsed: boolean) => void;
  setTimeWindow: (timeWindow: CatchUpWindow) => void;
  setEnvironmentId: (environmentId: EnvironmentId | "all") => void;
  setShowDismissed: (showDismissed: boolean) => void;
  setDockPlacement: (dockPlacement: CatchUpDockPlacement) => void;
  toggleDockPlacement: () => void;
  setLeftShelfMode: (mode: CatchUpLeftShelfMode) => void;
  toggleLeftShelfMode: () => void;
  setLeftShelfHeightPercent: (percent: number) => void;
  setRightPaneWidth: (width: number) => void;
  setProjectScope: (projectScope: CatchUpProjectScope) => void;
  dismissThread: (key: string, watermarkIso: string) => void;
  undismissThread: (key: string) => void;
  clearDismissed: () => void;
}

export const useCatchUpStore = create<CatchUpStoreState>((set) => ({
  open: false,
  view: "queue",
  activeFilters: [],
  collapsedSections: DEFAULT_COLLAPSED_SECTIONS,
  timeWindow: "1h",
  environmentId: "all",
  showDismissed: false,
  dismissedByThreadKey: loadDismissedMap(),
  dockPlacement: loadDockPlacement(),
  leftShelfMode: loadLeftShelfMode(),
  leftShelfHeightPercent: loadLeftShelfHeightPercent(),
  rightPaneWidth: loadRightPaneWidth(),
  projectScope: loadProjectScope(),
  setOpen: (open) => set({ open }),
  openCatchUp: (options) =>
    set((state) => ({
      open: true,
      view: options?.view ?? state.view,
      activeFilters: options?.filters !== undefined ? [...options.filters] : state.activeFilters,
      timeWindow: options?.timeWindow ?? state.timeWindow,
    })),
  closeCatchUp: () => set({ open: false }),
  toggleCatchUp: () => set((state) => ({ open: !state.open })),
  setView: (view) => set({ view }),
  toggleRecentView: () => set((state) => ({ view: state.view === "recent" ? "queue" : "recent" })),
  toggleFilter: (filter) =>
    set((state) => {
      const exists = state.activeFilters.includes(filter);
      return {
        view: "queue",
        activeFilters: exists
          ? state.activeFilters.filter((entry) => entry !== filter)
          : [...state.activeFilters, filter],
      };
    }),
  setActiveFilters: (filters) => set({ view: "queue", activeFilters: [...filters] }),
  clearFilters: () => set({ activeFilters: [] }),
  toggleSectionCollapsed: (section) =>
    set((state) => ({
      collapsedSections: {
        ...state.collapsedSections,
        [section]: !state.collapsedSections[section],
      },
    })),
  setSectionCollapsed: (section, collapsed) =>
    set((state) => ({
      collapsedSections: {
        ...state.collapsedSections,
        [section]: collapsed,
      },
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
  setLeftShelfMode: (leftShelfMode) => {
    saveLeftShelfMode(leftShelfMode);
    set({ leftShelfMode });
  },
  toggleLeftShelfMode: () =>
    set((state) => {
      const next: CatchUpLeftShelfMode = state.leftShelfMode === "full" ? "split" : "full";
      saveLeftShelfMode(next);
      return { leftShelfMode: next };
    }),
  setLeftShelfHeightPercent: (percent) => {
    const clamped = clampCatchUpLeftShelfHeightPercent(percent);
    saveLeftShelfHeightPercent(clamped);
    set({ leftShelfHeightPercent: clamped });
  },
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
