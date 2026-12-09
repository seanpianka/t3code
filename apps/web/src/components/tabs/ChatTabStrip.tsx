import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { ContextMenuItem, EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { PlusIcon, XIcon } from "lucide-react";
import {
  useEffect,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useShallow } from "zustand/react/shallow";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { type DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { hasDesktopAppChrome } from "../../env";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { cn, isMacPlatform } from "../../lib/utils";
import { readLocalApi } from "../../localApi";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { isInsideKeybindingCapture } from "../../shortcuts/dispatcher";
import { useEnvironmentIdentities } from "../../state/environments";
import { environmentThreadShells } from "../../state/threads";
import type { ThreadRouteTarget } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../../workspaceTitlebar";
import { deriveThreadTabAttention } from "../catchup/catchUpQueue.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { ChatTab } from "./chatTab.logic";
import { activateTabAndNavigate, navigateToThreadRouteTarget } from "./chatTabNavigation";
import { useChatTabStore } from "./chatTabStore";

type ChatTabContextMenuAction = "duplicate" | "close" | "close-others";

function deriveDraftTabTitle(prompt: string | undefined): string | null {
  if (!prompt) {
    return null;
  }
  const firstLine = prompt
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .find((line) => line.length > 0);
  if (!firstLine) {
    return null;
  }
  return firstLine.length > 64 ? `${firstLine.slice(0, 63).trimEnd()}…` : firstLine;
}

function parseShortcutDigit(event: KeyboardEvent): number | null {
  if (/^Digit[1-9]$/.test(event.code)) {
    return Number(event.code.slice(5));
  }
  if (/^[1-9]$/.test(event.key)) {
    return Number(event.key);
  }
  return null;
}

function DraftTabTitle({ draftId }: { readonly draftId: DraftId }) {
  const gt = useGT();
  const prompt = useComposerDraftStore((state) => state.draftsByThreadKey[draftId]?.prompt);
  return <>{deriveDraftTabTitle(prompt) ?? gt`New thread`}</>;
}

export function ChatTabShortcuts({
  activeRouteTarget,
  disabled = false,
}: {
  readonly activeRouteTarget: ThreadRouteTarget;
  readonly disabled?: boolean;
}) {
  const navigate = useNavigate();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown in capture phase for PWA-safe chat tab shortcuts
  useEffect(() => {
    if (disabled) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        isCommandPaletteOpen() ||
        isModelPickerOpen() ||
        isInsideKeybindingCapture(event.target)
      ) {
        return;
      }

      const isMac = isMacPlatform(navigator.platform);
      const modKey = isMac ? event.metaKey : event.ctrlKey;
      const otherMod = isMac ? event.ctrlKey : event.metaKey;
      if (!modKey || otherMod || event.shiftKey) {
        return;
      }

      if (!event.altKey) {
        const digit = parseShortcutDigit(event);
        if (digit === null) {
          return;
        }
        const store = useChatTabStore.getState();
        if (store.tabs.length <= 1) {
          return;
        }
        const targetTab = store.activateTabAtIndex(digit - 1);
        if (!targetTab) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void navigateToThreadRouteTarget(navigate, targetTab.target);
        return;
      }

      const lowerKey = event.key.toLowerCase();

      if (event.code === "KeyT" || lowerKey === "t") {
        event.preventDefault();
        event.stopPropagation();
        const store = useChatTabStore.getState();
        const nextTab = store.activeTabId
          ? (store.duplicateTab(store.activeTabId) ?? store.openInNewTab(activeRouteTarget))
          : store.openInNewTab(activeRouteTarget);
        void navigateToThreadRouteTarget(navigate, nextTab.target);
        return;
      }

      if (event.code === "KeyW" || lowerKey === "w") {
        const store = useChatTabStore.getState();
        const targetTabId = store.activeTabId ?? store.tabs[0]?.id ?? null;
        if (targetTabId === null) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const nextActiveTab = store.closeTab(targetTabId);
        if (nextActiveTab) {
          void navigateToThreadRouteTarget(navigate, nextActiveTab.target);
        } else {
          void navigate({ to: "/" });
        }
        return;
      }

      if (event.code === "KeyR" || lowerKey === "r") {
        const store = useChatTabStore.getState();
        if (store.closedTabs.length === 0) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const reopenedTab = store.reopenClosedTab();
        if (reopenedTab) {
          void navigateToThreadRouteTarget(navigate, reopenedTab.target);
        }
        return;
      }

      const isPrev = event.code === "BracketLeft" || event.key === "[";
      const isNext = event.code === "BracketRight" || event.key === "]";
      if (isPrev || isNext) {
        if (isTerminalFocused()) {
          return;
        }
        const store = useChatTabStore.getState();
        if (store.tabs.length <= 1) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const adjacentTab = store.activateAdjacentTab(isPrev ? -1 : 1);
        if (adjacentTab) {
          void navigateToThreadRouteTarget(navigate, adjacentTab.target);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [activeRouteTarget, disabled, navigate]);

  return null;
}

export function ChatTabStrip({
  activeRouteTarget,
}: {
  readonly activeRouteTarget: ThreadRouteTarget;
}) {
  const hasMultipleTabs = useChatTabStore((state) => state.tabs.length >= 2);
  if (!hasMultipleTabs) {
    return null;
  }
  return <ChatTabStripContent activeRouteTarget={activeRouteTarget} />;
}

function ChatTabStripContent({
  activeRouteTarget,
}: {
  readonly activeRouteTarget: ThreadRouteTarget;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const tabs = useChatTabStore((state) => state.tabs);
  const activeTabId = useChatTabStore((state) => state.activeTabId);
  const threadShells = useAtomValue(environmentThreadShells.threadShellsAtom);
  const localVisitedAtByKey = useUiStateStore((state) => state.threadLastVisitedAtById);
  const environments = useEnvironmentIdentities();
  const draftEnvironmentById = useComposerDraftStore(
    useShallow((state) => {
      const map: Record<string, EnvironmentId | undefined> = {};
      for (const tab of tabs) {
        if (tab.target.kind === "draft") {
          map[tab.target.draftId] =
            state.draftThreadsByThreadKey[tab.target.draftId]?.environmentId;
        }
      }
      return map;
    }),
  );

  const desktopChrome = hasDesktopAppChrome();
  const threadShellByKey = new Map<string, EnvironmentThreadShell>(
    threadShells.map((shell) => [
      scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)),
      shell,
    ]),
  );
  const environmentLabelById = new Map<EnvironmentId, string>(
    environments.map((environment) => [environment.environmentId, environment.label]),
  );

  const distinctEnvironmentIds = new Set<EnvironmentId>();
  for (const tab of tabs) {
    if (tab.target.kind === "server") {
      distinctEnvironmentIds.add(tab.target.threadRef.environmentId);
    } else {
      const draftEnvId = draftEnvironmentById[tab.target.draftId];
      if (draftEnvId) {
        distinctEnvironmentIds.add(draftEnvId);
      }
    }
  }
  const showEnvironmentBadge = distinctEnvironmentIds.size > 1;

  const closeTabById = (tabId: string) => {
    const store = useChatTabStore.getState();
    const wasActive = store.activeTabId === tabId;
    const nextActiveTab = store.closeTab(tabId);
    if (wasActive) {
      if (nextActiveTab) {
        void navigateToThreadRouteTarget(navigate, nextActiveTab.target);
      } else {
        void navigate({ to: "/" });
      }
    }
  };

  const handleDuplicateTab = (tabId: string) => {
    const duplicated = useChatTabStore.getState().duplicateTab(tabId);
    if (duplicated) {
      void navigateToThreadRouteTarget(navigate, duplicated.target);
    }
  };

  const handleDuplicateActiveTab = () => {
    const store = useChatTabStore.getState();
    const nextTab = store.activeTabId
      ? (store.duplicateTab(store.activeTabId) ?? store.openInNewTab(activeRouteTarget))
      : store.openInNewTab(activeRouteTarget);
    void navigateToThreadRouteTarget(navigate, nextTab.target);
  };

  const handleTabContextMenu = (event: ReactMouseEvent, tab: ChatTab) => {
    event.preventDefault();
    const api = readLocalApi();
    if (!api) {
      return;
    }
    const menuItems: ReadonlyArray<ContextMenuItem<ChatTabContextMenuAction>> = [
      { id: "duplicate", label: gt`Duplicate tab`, icon: "copy" },
      { id: "close", label: gt`Close tab` },
      { id: "close-others", label: gt`Close other tabs`, disabled: tabs.length <= 1 },
    ];
    const position = { x: event.clientX, y: event.clientY };
    const source = contextMenuSourceOf(event);
    void (async () => {
      const result = await settlePromise(() => api.contextMenu.show(menuItems, position, source));
      if (result._tag === "Failure" || result.value === null) {
        return;
      }
      if (result.value === "duplicate") {
        handleDuplicateTab(tab.id);
      } else if (result.value === "close") {
        closeTabById(tab.id);
      } else if (result.value === "close-others") {
        const nextActiveTab = useChatTabStore.getState().closeOtherTabs(tab.id);
        if (nextActiveTab) {
          void navigateToThreadRouteTarget(navigate, nextActiveTab.target);
        }
      }
    })();
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>, tab: ChatTab) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activateTabAndNavigate(navigate, tab);
      return;
    }
    if (
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight" ||
      event.key === "Home" ||
      event.key === "End"
    ) {
      const tablist = event.currentTarget.closest('[role="tablist"]');
      if (!tablist) {
        return;
      }
      const tabElements = Array.from(tablist.querySelectorAll<HTMLElement>('[role="tab"]'));
      if (tabElements.length === 0) {
        return;
      }
      const currentIndex = tabElements.indexOf(event.currentTarget);
      if (currentIndex === -1) {
        return;
      }
      event.preventDefault();
      const nextIndex =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? tabElements.length - 1
            : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + tabElements.length) %
              tabElements.length;
      tabElements[nextIndex]?.focus();
    }
  };

  return (
    <div
      data-chat-tab-strip=""
      role="tablist"
      aria-label={gt`Open chat tabs`}
      className={cn(
        "flex h-9 shrink-0 items-center gap-1 border-b border-border/70 bg-background/95 px-2",
        desktopChrome && "drag-region",
        desktopChrome && "wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      <div
        className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        data-drag-region-clipped-no-drag={desktopChrome ? "" : undefined}
      >
        {tabs.map((tab, index) => {
          const isActive = tab.id === activeTabId;
          const shell =
            tab.target.kind === "server"
              ? (threadShellByKey.get(scopedThreadKey(tab.target.threadRef)) ?? null)
              : null;
          const attention =
            !isActive && shell !== null
              ? deriveThreadTabAttention(shell, localVisitedAtByKey)
              : null;
          const tabEnvironmentId =
            tab.target.kind === "server"
              ? tab.target.threadRef.environmentId
              : (draftEnvironmentById[tab.target.draftId] ?? null);
          const environmentLabel =
            showEnvironmentBadge && tabEnvironmentId
              ? (environmentLabelById.get(tabEnvironmentId) ?? tabEnvironmentId)
              : null;

          return (
            <div
              key={tab.id}
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              data-chat-tab-id={tab.id}
              onClick={() => activateTabAndNavigate(navigate, tab)}
              onKeyDown={(event) => handleTabKeyDown(event, tab)}
              onMouseDown={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                }
              }}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                  event.stopPropagation();
                  closeTabById(tab.id);
                }
              }}
              onContextMenu={(event) => handleTabContextMenu(event, tab)}
              className={cn(
                "group/chat-tab flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                isActive
                  ? "border-border bg-accent text-foreground shadow-2xs"
                  : "border-transparent text-muted-foreground hover:bg-accent/50 hover:text-foreground",
              )}
            >
              {index < 9 ? (
                <span className="font-mono text-3xs text-muted-foreground/70 tabular-nums">
                  {index + 1}
                </span>
              ) : null}
              {attention === "attention" ? (
                <span
                  role="img"
                  data-tab-attention="attention"
                  aria-label={gt`Needs attention`}
                  className="size-1.5 shrink-0 rounded-full bg-warning"
                />
              ) : attention === "unread" ? (
                <span
                  role="img"
                  data-tab-attention="unread"
                  aria-label={gt`Unread update`}
                  className="size-1.5 shrink-0 rounded-full bg-primary"
                />
              ) : null}
              <span className="max-w-44 truncate font-medium">
                {tab.target.kind === "server" ? (
                  shell?.title?.trim() || gt`Untitled thread`
                ) : (
                  <DraftTabTitle draftId={tab.target.draftId} />
                )}
              </span>
              {environmentLabel ? (
                <span
                  data-chat-tab-env={tabEnvironmentId ?? undefined}
                  className="max-w-20 shrink-0 truncate rounded bg-muted px-1 text-3xs text-muted-foreground"
                >
                  {environmentLabel}
                </span>
              ) : null}
              <button
                type="button"
                aria-label={gt`Close tab`}
                onClick={(event) => {
                  event.stopPropagation();
                  closeTabById(tab.id);
                }}
                className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground/70 outline-none hover:bg-background/80 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <XIcon aria-hidden className="size-3" />
              </button>
            </div>
          );
        })}
      </div>
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-label={gt`Duplicate active tab`}
            onClick={handleDuplicateActiveTab}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
        label={
          <>
            <T>Duplicate active tab</T>
          </>
        }
      >
        <PlusIcon aria-hidden className="size-3.5" />
      </SharedTooltipTrigger>
    </div>
  );
}
