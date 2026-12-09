import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { hasDesktopAppChrome, isElectron, isStandalonePwa } from "./env";
import { canNavigateHistory, hasNavigationHistoryApi } from "./navigationHistory";

function stubMatchMedia(matchedQueries: readonly string[]) {
  return (query: string) => ({
    matches: matchedQueries.includes(query),
  });
}

describe("env", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  describe("isStandalonePwa", () => {
    it("returns false when window is undefined", () => {
      vi.stubGlobal("window", undefined);
      vi.stubGlobal("navigator", { standalone: true });

      expect(isStandalonePwa()).toBe(false);
    });

    it("returns false when matchMedia and navigator are unavailable", () => {
      vi.stubGlobal("window", {});
      vi.stubGlobal("navigator", undefined);

      expect(isStandalonePwa()).toBe(false);
    });

    it("returns false in a regular browser tab", () => {
      vi.stubGlobal("window", { matchMedia: stubMatchMedia([]) });
      vi.stubGlobal("navigator", {});

      expect(isStandalonePwa()).toBe(false);
    });

    it("returns true when display-mode is window-controls-overlay", () => {
      vi.stubGlobal("window", {
        matchMedia: stubMatchMedia(["(display-mode: window-controls-overlay)"]),
      });
      vi.stubGlobal("navigator", {});

      expect(isStandalonePwa()).toBe(true);
    });

    it("returns true when display-mode is standalone", () => {
      vi.stubGlobal("window", {
        matchMedia: stubMatchMedia(["(display-mode: standalone)"]),
      });
      vi.stubGlobal("navigator", {});

      expect(isStandalonePwa()).toBe(true);
    });

    it("returns true when navigator.standalone is true even without matchMedia", () => {
      vi.stubGlobal("window", {});
      vi.stubGlobal("navigator", { standalone: true });

      expect(isStandalonePwa()).toBe(true);
    });
  });

  describe("hasDesktopAppChrome", () => {
    it("returns false in a regular browser tab", () => {
      vi.stubGlobal("window", { matchMedia: stubMatchMedia([]) });
      vi.stubGlobal("navigator", {});

      expect(isElectron).toBe(false);
      expect(hasDesktopAppChrome()).toBe(false);
    });

    it("returns true in a standalone PWA without desktopBridge", () => {
      vi.stubGlobal("window", {
        matchMedia: stubMatchMedia(["(display-mode: window-controls-overlay)"]),
      });
      vi.stubGlobal("navigator", {});

      expect(hasDesktopAppChrome()).toBe(true);
    });

    it("returns true in Electron even when display-mode is not standalone", async () => {
      vi.stubGlobal("window", {
        desktopBridge: {},
        matchMedia: stubMatchMedia([]),
      });
      vi.stubGlobal("navigator", {});
      vi.resetModules();

      const freshEnv = await import("./env");
      expect(freshEnv.isElectron).toBe(true);
      expect(freshEnv.isStandalonePwa()).toBe(false);
      expect(freshEnv.hasDesktopAppChrome()).toBe(true);
    });
  });

  describe("navigationHistory", () => {
    it("returns false safely when window.navigation is unavailable (e.g. Safari)", () => {
      vi.stubGlobal("window", {});

      expect(hasNavigationHistoryApi()).toBe(false);
      expect(canNavigateHistory("back")).toBe(false);
      expect(canNavigateHistory("forward")).toBe(false);
    });

    it("reads canGoBack and canGoForward when window.navigation is available", () => {
      vi.stubGlobal("window", {
        navigation: {
          canGoBack: true,
          canGoForward: false,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
      });

      expect(hasNavigationHistoryApi()).toBe(true);
      expect(canNavigateHistory("back")).toBe(true);
      expect(canNavigateHistory("forward")).toBe(false);
    });
  });
});
