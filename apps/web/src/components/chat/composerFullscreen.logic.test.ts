import { describe, expect, it } from "vite-plus/test";

import { countComposerStats, shouldCloseFullscreenOnEscape } from "./composerFullscreen.logic";

describe("countComposerStats", () => {
  it("returns zeroes for an empty prompt", () => {
    expect(countComposerStats("")).toEqual({ words: 0, lines: 0, chars: 0 });
  });

  it("counts words, lines, and characters across multiline markdown", () => {
    const markdown = "# Heading\n\n- First item\n- Second item";
    expect(countComposerStats(markdown)).toEqual({
      words: 8,
      lines: 4,
      chars: markdown.length,
    });
  });

  it("handles whitespace-only drafts without counting empty words", () => {
    expect(countComposerStats("   \n  ")).toEqual({ words: 0, lines: 2, chars: 6 });
  });
});

describe("shouldCloseFullscreenOnEscape", () => {
  it("closes only when fullscreen is open and no child popup owns Escape", () => {
    expect(
      shouldCloseFullscreenOnEscape({
        isFullscreen: true,
        hasOpenComposerMenu: false,
        hasOpenStashMenu: false,
        hasOpenPreviewFile: false,
        hasOpenModelPicker: false,
      }),
    ).toBe(true);

    expect(
      shouldCloseFullscreenOnEscape({
        isFullscreen: true,
        hasOpenComposerMenu: true,
        hasOpenStashMenu: false,
        hasOpenPreviewFile: false,
        hasOpenModelPicker: false,
      }),
    ).toBe(false);

    expect(
      shouldCloseFullscreenOnEscape({
        isFullscreen: false,
        hasOpenComposerMenu: false,
        hasOpenStashMenu: false,
        hasOpenPreviewFile: false,
        hasOpenModelPicker: false,
      }),
    ).toBe(false);
  });
});
