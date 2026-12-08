import { useGT } from "gt-react";
import { CodeIcon, Columns2Icon, FilePenLineIcon, Minimize2Icon, TypeIcon } from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { isMacPlatform } from "~/lib/utils";
import { countComposerStats, type FullscreenComposerViewMode } from "./composerFullscreen.logic";

export function FullscreenComposerHeader({
  title,
  text,
  richTextEnabled,
  viewMode,
  onViewModeChange,
  onToggleRichText,
  onExit,
}: {
  title: string;
  text: string;
  richTextEnabled: boolean;
  viewMode: FullscreenComposerViewMode;
  onViewModeChange: (mode: FullscreenComposerViewMode) => void;
  onToggleRichText: () => void;
  onExit: () => void;
}) {
  const gt = useGT();
  const stats = countComposerStats(text);
  const isMac = isMacPlatform(navigator.platform);
  const sendShortcut = isMac ? "⌘↵" : "Ctrl+↵";
  const toggleShortcut = isMac ? "⌘⌥F" : "Ctrl+Alt+F";

  return (
    <div
      data-slot="fullscreen-composer-header"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-2.5"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="max-w-72 truncate text-sm font-medium text-foreground">{title}</span>
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              onClick={onToggleRichText}
              className="cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <Badge size="sm" variant={richTextEnabled ? "info" : "secondary"}>
                {richTextEnabled ? <TypeIcon /> : <CodeIcon />}
                {richTextEnabled ? gt`Live Markdown` : gt`Plain Markdown`}
              </Badge>
            </button>
          }
          label={
            richTextEnabled
              ? gt`Switch to plain Markdown source`
              : gt`Switch to live formatted Markdown`
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
          <Button
            type="button"
            size="micro"
            variant={viewMode === "write" ? "secondary" : "ghost-muted"}
            onClick={() => onViewModeChange("write")}
          >
            <FilePenLineIcon />
            {gt`Write`}
          </Button>
          <Button
            type="button"
            size="micro"
            variant={viewMode === "split" ? "secondary" : "ghost-muted"}
            onClick={() => onViewModeChange("split")}
          >
            <Columns2Icon />
            {gt`Split preview`}
          </Button>
        </div>

        <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
          {gt`${{ words: stats.words }}w · ${{ lines: stats.lines }}L`}
        </span>

        <span className="hidden items-center gap-1 text-xs text-muted-foreground md:inline-flex">
          <Kbd>Enter</Kbd>
          <span>{gt`newline`}</span>
          <span aria-hidden>·</span>
          <Kbd>{sendShortcut}</Kbd>
          <span>{gt`send`}</span>
        </span>

        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="xs"
              variant="ghost-muted"
              data-testid="composer-fullscreen-exit"
              onClick={onExit}
            >
              <Minimize2Icon />
              <span>{gt`Exit`}</span>
              <Kbd>Esc</Kbd>
            </Button>
          }
          label={gt`Exit fullscreen (${{ shortcut: toggleShortcut }})`}
        />
      </div>
    </div>
  );
}
