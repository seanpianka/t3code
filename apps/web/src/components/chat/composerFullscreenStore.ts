import { create } from "zustand";

import type { FullscreenComposerViewMode } from "./composerFullscreen.logic";

const VIEW_MODE_STORAGE_KEY = "t3code:composer-fullscreen-view:v1";

function loadInitialViewMode(): FullscreenComposerViewMode {
  if (typeof window === "undefined") return "write";
  try {
    const stored = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    return stored === "split" ? "split" : "write";
  } catch {
    return "write";
  }
}

function saveViewMode(viewMode: FullscreenComposerViewMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewMode);
  } catch {}
}

interface ComposerFullscreenState {
  fullscreen: boolean;
  viewMode: FullscreenComposerViewMode;
  openFullscreen: () => void;
  closeFullscreen: () => void;
  toggleFullscreen: () => void;
  setViewMode: (viewMode: FullscreenComposerViewMode) => void;
}

export const useComposerFullscreenStore = create<ComposerFullscreenState>((set) => ({
  fullscreen: false,
  viewMode: loadInitialViewMode(),
  openFullscreen: () => set({ fullscreen: true }),
  closeFullscreen: () => set({ fullscreen: false }),
  toggleFullscreen: () => set((state) => ({ fullscreen: !state.fullscreen })),
  setViewMode: (viewMode) => {
    saveViewMode(viewMode);
    set({ viewMode });
  },
}));
