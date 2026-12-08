export type FullscreenComposerViewMode = "write" | "split";

export interface ComposerDocumentStats {
  readonly words: number;
  readonly lines: number;
  readonly chars: number;
}

export function countComposerStats(text: string): ComposerDocumentStats {
  if (text.length === 0) {
    return { words: 0, lines: 0, chars: 0 };
  }
  const trimmed = text.trim();
  const words = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
  const lines = text.split(/\r\n|\r|\n/).length;
  return { words, lines, chars: text.length };
}

export function shouldCloseFullscreenOnEscape(input: {
  readonly isFullscreen: boolean;
  readonly hasOpenComposerMenu: boolean;
  readonly hasOpenStashMenu: boolean;
  readonly hasOpenPreviewFile: boolean;
  readonly hasOpenModelPicker: boolean;
}): boolean {
  if (!input.isFullscreen) return false;
  if (
    input.hasOpenComposerMenu ||
    input.hasOpenStashMenu ||
    input.hasOpenPreviewFile ||
    input.hasOpenModelPicker
  ) {
    return false;
  }
  return true;
}
