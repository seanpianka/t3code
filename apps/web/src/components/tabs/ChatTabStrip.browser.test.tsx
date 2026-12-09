import { RegistryContext } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { Atom, AtomRegistry } from "effect/reactivity";
import type { CSSProperties } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { act, render } from "../../../test/render";
import { isMacPlatform } from "../../lib/utils";
import type { ThreadRouteTarget } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { WorkspaceTitlebarControls } from "../chat/PanelLayoutControls";
import { ChatTabShortcuts, ChatTabStrip } from "./ChatTabStrip";
import { useChatTabStore } from "./chatTabStore";

const ENV_A = EnvironmentId.make("env-alpha");
const ENV_B = EnvironmentId.make("env-beta");
const THREAD_1 = ThreadId.make("thread-1");
const THREAD_2 = ThreadId.make("thread-2");
const THREAD_3 = ThreadId.make("thread-3");

const mockState = vi.hoisted(() => ({
  shellsAtom: null as unknown as Atom.Writable<ReadonlyArray<EnvironmentThreadShell>>,
  identities: [] as Array<{ readonly environmentId: EnvironmentId; readonly label: string }>,
}));

vi.mock(import("../../state/threads"), () => ({
  environmentThreadShells: {
    get threadShellsAtom() {
      return mockState.shellsAtom;
    },
  } as never,
}));

vi.mock(import("../../state/environments"), () => ({
  useEnvironmentIdentities: () => mockState.identities as never,
}));

function makeServerTarget(environmentId: EnvironmentId, threadId: ThreadId): ThreadRouteTarget {
  return {
    kind: "server",
    threadRef: scopeThreadRef(environmentId, threadId),
  };
}

function makeThreadShell(
  overrides: Partial<EnvironmentThreadShell> & {
    readonly environmentId: EnvironmentId;
    readonly id: ThreadId;
    readonly title: string;
  },
): EnvironmentThreadShell {
  return {
    projectId: ProjectId.make("proj-1"),
    createdAt: "2026-04-01T10:00:00.000Z",
    updatedAt: "2026-04-01T10:05:00.000Z",
    archivedAt: null,
    deletedAt: null,
    branch: null,
    worktreePath: null,
    modelSelection: {
      instanceId: "claude-code" as never,
      model: "claude-sonnet-4-5" as never,
    } as never,
    runtimeMode: "full-access" as never,
    interactionMode: "default" as never,
    status: "idle" as never,
    latestRun: null,
    runtime: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingUserInputAt: null,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    settledOverride: null,
    settledAt: null,
    snoozedUntil: null,
    pinnedAt: null,
    lastVisitedAt: null,
    lineage: {
      rootThreadId: overrides.id,
      parentThreadId: null,
      relationshipToParent: null,
    },
    providerInstanceHistory: [],
    pullRequests: [],
    linkedPullRequest: null,
    branchPullRequest: null,
    ...overrides,
  } as EnvironmentThreadShell;
}

function setup(shells: ReadonlyArray<EnvironmentThreadShell> = []) {
  const shellsAtom = Atom.make<ReadonlyArray<EnvironmentThreadShell>>(shells);
  mockState.shellsAtom = shellsAtom;
  mockState.identities = [
    { environmentId: ENV_A, label: "MacBook" },
    { environmentId: ENV_B, label: "Linux Box" },
  ];
  useChatTabStore.getState().reset();
  useUiStateStore.setState({ threadLastVisitedAtById: {} });
  return {
    shellsAtom,
    registry: AtomRegistry.make(),
  };
}

function dispatchModKey(
  target: EventTarget,
  options: {
    readonly key: string;
    readonly code: string;
    readonly altKey?: boolean;
    readonly shiftKey?: boolean;
  },
): KeyboardEvent {
  const isMac = isMacPlatform(navigator.platform);
  const event = new KeyboardEvent("keydown", {
    key: options.key,
    code: options.code,
    metaKey: isMac,
    ctrlKey: !isMac,
    altKey: options.altKey ?? false,
    shiftKey: options.shiftKey ?? false,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

describe("ChatTabStrip & ChatTabShortcuts", () => {
  it("auto-hides at 1 tab and renders indices, titles, environment badges, and static attention dots at 2+ tabs", async () => {
    const shells: EnvironmentThreadShell[] = [
      makeThreadShell({
        environmentId: ENV_A,
        id: THREAD_1,
        title: "Refactor parser",
        hasPendingApprovals: true,
      }),
      makeThreadShell({
        environmentId: ENV_B,
        id: THREAD_2,
        title: "Fix deploy script",
        hasPendingApprovals: true,
      }),
      makeThreadShell({
        environmentId: ENV_A,
        id: THREAD_3,
        title: "Add metrics",
        lastVisitedAt: "2026-04-01T10:00:00.000Z",
        latestRun: {
          runId: "run-3" as never,
          status: "completed",
          requestedAt: "2026-04-01T10:01:00.000Z",
          startedAt: "2026-04-01T10:01:00.000Z",
          completedAt: "2026-04-01T10:02:00.000Z",
        } as never,
      }),
    ];
    const { registry } = setup(shells);
    using _registry = { [Symbol.dispose]: () => registry.dispose() };

    const target1 = makeServerTarget(ENV_A, THREAD_1);
    const target2 = makeServerTarget(ENV_B, THREAD_2);
    const target3 = makeServerTarget(ENV_A, THREAD_3);

    const tab1 = useChatTabStore.getState().openInNewTab(target1);

    await using screen = await render(
      <RegistryContext value={registry}>
        <ChatTabShortcuts activeRouteTarget={target1} />
        <ChatTabStrip activeRouteTarget={target1} />
      </RegistryContext>,
      { router: `/${ENV_A}/${THREAD_1}` },
    );

    // Auto-hides at 1 tab
    expect(screen.container.querySelector("[data-chat-tab-strip]")).toBeNull();

    // Open second tab on a second environment and third tab on first environment, then return to tab1
    await act(() => {
      useChatTabStore.getState().openInNewTab(target2);
      useChatTabStore.getState().openInNewTab(target3);
      useChatTabStore.getState().activateTab(tab1.id);
    });

    const strip = screen.container.querySelector("[data-chat-tab-strip]");
    expect(strip).not.toBeNull();
    expect(strip?.getAttribute("role")).toBe("tablist");

    const tabs = Array.from(screen.container.querySelectorAll<HTMLElement>('[role="tab"]'));
    expect(tabs).toHaveLength(3);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("false");
    expect(tabs[2]?.getAttribute("aria-selected")).toBe("false");

    // Indices 1, 2, 3 and titles
    expect(tabs[0]?.textContent).toContain("1");
    expect(tabs[0]?.textContent).toContain("Refactor parser");
    expect(tabs[1]?.textContent).toContain("2");
    expect(tabs[1]?.textContent).toContain("Fix deploy script");
    expect(tabs[2]?.textContent).toContain("3");
    expect(tabs[2]?.textContent).toContain("Add metrics");

    // Compact environment badges shown because tabs span 2 environments
    expect(tabs[0]?.textContent).toContain("MacBook");
    expect(tabs[1]?.textContent).toContain("Linux Box");

    // Active tab has NO attention dot; background tabs show static attention & unread dots
    expect(tabs[0]?.querySelector("[data-tab-attention]")).toBeNull();
    const attentionDot = tabs[1]?.querySelector<HTMLElement>('[data-tab-attention="attention"]');
    expect(attentionDot).not.toBeNull();
    expect(attentionDot?.className).not.toMatch(/animate-/);
    const unreadDot = tabs[2]?.querySelector<HTMLElement>('[data-tab-attention="unread"]');
    expect(unreadDot).not.toBeNull();
    expect(unreadDot?.className).not.toMatch(/animate-/);

    // Roving keyboard focus with ArrowRight, ArrowLeft (wrapping), End, and Home
    tabs[0]!.focus();
    expect(document.activeElement).toBe(tabs[0]);
    await act(() => {
      tabs[0]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(tabs[1]);
    await act(() => {
      tabs[1]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(tabs[2]);
    await act(() => {
      tabs[2]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(tabs[0]);
    await act(() => {
      tabs[0]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(tabs[2]);
    await act(() => {
      tabs[2]!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(tabs[0]);
  });

  it("handles Mod+1..9 when 2+ tabs are open and lets it fall through at 1 tab", async () => {
    const shells: EnvironmentThreadShell[] = [
      makeThreadShell({ environmentId: ENV_A, id: THREAD_1, title: "Thread One" }),
      makeThreadShell({ environmentId: ENV_A, id: THREAD_2, title: "Thread Two" }),
    ];
    const { registry } = setup(shells);
    using _registry = { [Symbol.dispose]: () => registry.dispose() };

    const target1 = makeServerTarget(ENV_A, THREAD_1);
    const target2 = makeServerTarget(ENV_A, THREAD_2);
    const tab1 = useChatTabStore.getState().openInNewTab(target1);

    await using screen = await render(
      <RegistryContext value={registry}>
        <ChatTabShortcuts activeRouteTarget={target1} />
        <ChatTabStrip activeRouteTarget={target1} />
      </RegistryContext>,
      { router: `/${ENV_A}/${THREAD_1}` },
    );

    // At 1 tab: Mod+1 must NOT call preventDefault so Sidebar jump still receives it
    let singleTabEvent!: KeyboardEvent;
    await act(() => {
      singleTabEvent = dispatchModKey(window, { key: "1", code: "Digit1" });
    });
    expect(singleTabEvent.defaultPrevented).toBe(false);

    // Add second tab -> Mod+2 jumps to tab 2, Mod+1 jumps back to tab 1
    let tab2Id = "";
    await act(() => {
      const opened = useChatTabStore.getState().openInNewTab(target2, { activate: false });
      tab2Id = opened.id;
    });

    let jumpToTwo!: KeyboardEvent;
    await act(() => {
      jumpToTwo = dispatchModKey(window, { key: "2", code: "Digit2" });
    });
    expect(jumpToTwo.defaultPrevented).toBe(true);
    expect(useChatTabStore.getState().activeTabId).toBe(tab2Id);
    await vi.waitFor(() => {
      expect(screen.router?.state.location.pathname).toBe(`/${ENV_A}/${THREAD_2}`);
    });

    let jumpToOne!: KeyboardEvent;
    await act(() => {
      jumpToOne = dispatchModKey(window, { key: "1", code: "Digit1" });
    });
    expect(jumpToOne.defaultPrevented).toBe(true);
    expect(useChatTabStore.getState().activeTabId).toBe(tab1.id);
    await vi.waitFor(() => {
      expect(screen.router?.state.location.pathname).toBe(`/${ENV_A}/${THREAD_1}`);
    });
  });

  it("handles Mod+Alt+T/W/R and Mod+Alt+[/] (respecting terminal focus) and never intercepts Mod+W or Mod+N", async () => {
    const shells: EnvironmentThreadShell[] = [
      makeThreadShell({ environmentId: ENV_A, id: THREAD_1, title: "Alpha" }),
      makeThreadShell({ environmentId: ENV_A, id: THREAD_2, title: "Beta" }),
    ];
    const { registry } = setup(shells);
    using _registry = { [Symbol.dispose]: () => registry.dispose() };

    const target1 = makeServerTarget(ENV_A, THREAD_1);
    const target2 = makeServerTarget(ENV_A, THREAD_2);
    const tab1 = useChatTabStore.getState().openInNewTab(target1);

    await using screen = await render(
      <RegistryContext value={registry}>
        <ChatTabShortcuts activeRouteTarget={target1} />
        <ChatTabStrip activeRouteTarget={target1} />
        <div data-terminal-owner="drawer" data-terminal-surface="">
          <textarea data-testid="terminal-input" />
        </div>
      </RegistryContext>,
      { router: `/${ENV_A}/${THREAD_1}` },
    );

    // Mod+W and Mod+N must NEVER be intercepted
    let modW!: KeyboardEvent;
    let modN!: KeyboardEvent;
    await act(() => {
      modW = dispatchModKey(window, { key: "w", code: "KeyW" });
      modN = dispatchModKey(window, { key: "n", code: "KeyN" });
    });
    expect(modW.defaultPrevented).toBe(false);
    expect(modN.defaultPrevented).toBe(false);

    // Mod+Alt+T duplicates active tab even when starting from 1 tab
    let dupEvent!: KeyboardEvent;
    await act(() => {
      dupEvent = dispatchModKey(window, { key: "t", code: "KeyT", altKey: true });
    });
    expect(dupEvent.defaultPrevented).toBe(true);
    expect(useChatTabStore.getState().tabs).toHaveLength(2);
    const duplicatedId = useChatTabStore.getState().activeTabId;
    expect(duplicatedId).not.toBe(tab1.id);

    // Open a distinct second thread tab so cycling updates route too
    let tabBetaId = "";
    await act(() => {
      tabBetaId = useChatTabStore.getState().openInNewTab(target2).id;
    });
    expect(useChatTabStore.getState().tabs).toHaveLength(3);
    expect(useChatTabStore.getState().activeTabId).toBe(tabBetaId);

    // Mod+Alt+[ cycles backward
    let prevEvent!: KeyboardEvent;
    await act(() => {
      prevEvent = dispatchModKey(window, { key: "[", code: "BracketLeft", altKey: true });
    });
    expect(prevEvent.defaultPrevented).toBe(true);
    expect(useChatTabStore.getState().activeTabId).toBe(duplicatedId);

    // Mod+Alt+] cycles forward
    let nextEvent!: KeyboardEvent;
    await act(() => {
      nextEvent = dispatchModKey(window, { key: "]", code: "BracketRight", altKey: true });
    });
    expect(nextEvent.defaultPrevented).toBe(true);
    expect(useChatTabStore.getState().activeTabId).toBe(tabBetaId);

    // When focus is inside a terminal, Mod+Alt+[ and Mod+Alt+] are ignored
    const terminalInput = screen.container.querySelector<HTMLTextAreaElement>(
      '[data-testid="terminal-input"]',
    );
    expect(terminalInput).not.toBeNull();
    terminalInput!.focus();
    expect(document.activeElement).toBe(terminalInput);

    let terminalPrevEvent!: KeyboardEvent;
    let terminalNextEvent!: KeyboardEvent;
    await act(() => {
      terminalPrevEvent = dispatchModKey(terminalInput!, {
        key: "[",
        code: "BracketLeft",
        altKey: true,
      });
      terminalNextEvent = dispatchModKey(terminalInput!, {
        key: "]",
        code: "BracketRight",
        altKey: true,
      });
    });
    expect(terminalPrevEvent.defaultPrevented).toBe(false);
    expect(terminalNextEvent.defaultPrevented).toBe(false);
    expect(useChatTabStore.getState().activeTabId).toBe(tabBetaId);

    terminalInput!.blur();

    // Mod+Alt+W closes active tab (tabBeta)
    let closeEvent!: KeyboardEvent;
    await act(() => {
      closeEvent = dispatchModKey(window, { key: "w", code: "KeyW", altKey: true });
    });
    expect(closeEvent.defaultPrevented).toBe(true);
    expect(useChatTabStore.getState().tabs).toHaveLength(2);
    expect(useChatTabStore.getState().closedTabs).toHaveLength(1);
    expect(useChatTabStore.getState().closedTabs[0]?.id).toBe(tabBetaId);

    // Mod+Alt+R reopens the closed tab and navigates to it
    let reopenEvent!: KeyboardEvent;
    await act(() => {
      reopenEvent = dispatchModKey(window, { key: "r", code: "KeyR", altKey: true });
    });
    expect(reopenEvent.defaultPrevented).toBe(true);
    expect(useChatTabStore.getState().tabs).toHaveLength(3);
    expect(useChatTabStore.getState().activeTabId).toBe(tabBetaId);
    await vi.waitFor(() => {
      expect(screen.router?.state.location.pathname).toBe(`/${ENV_A}/${THREAD_2}`);
    });
  });

  it("offsets WorkspaceTitlebarControls below ChatTabStrip so controls align with the chat header row", async () => {
    const shells: EnvironmentThreadShell[] = [
      makeThreadShell({ environmentId: ENV_A, id: THREAD_1, title: "First thread" }),
      makeThreadShell({ environmentId: ENV_A, id: THREAD_2, title: "Second thread" }),
    ];
    const { registry } = setup(shells);
    using _registry = { [Symbol.dispose]: () => registry.dispose() };

    const target1 = makeServerTarget(ENV_A, THREAD_1);
    const target2 = makeServerTarget(ENV_A, THREAD_2);
    useChatTabStore.getState().openInNewTab(target1);

    function Harness() {
      const tabCount = useChatTabStore((state) => state.tabs.length);
      return (
        <div
          className="fixed inset-0 flex flex-col"
          style={
            {
              "--chat-tab-strip-height": tabCount >= 2 ? "2.25rem" : "0px",
            } as CSSProperties
          }
        >
          <ChatTabStrip activeRouteTarget={target1} />
          <header
            data-testid="chat-header"
            className="flex h-[var(--workspace-topbar-height)] shrink-0 items-center"
          >
            Header
          </header>
          <WorkspaceTitlebarControls
            showMaximizeControl
            rightPanelOpen
            animationsActive={false}
            maximized={false}
            onToggleMaximized={() => {}}
            maximizeShortcutLabel={null}
          >
            <button type="button">Panel</button>
          </WorkspaceTitlebarControls>
        </div>
      );
    }

    await using screen = await render(
      <RegistryContext value={registry}>
        <Harness />
      </RegistryContext>,
      { router: `/${ENV_A}/${THREAD_1}` },
    );

    const header = screen.container.querySelector<HTMLElement>('[data-testid="chat-header"]')!;
    const controls = screen.container.querySelector<HTMLElement>(
      "[data-workspace-titlebar-controls]",
    )!;

    // 1 tab: strip hidden, controls align with top header
    expect(screen.container.querySelector("[data-chat-tab-strip]")).toBeNull();
    expect(controls.getBoundingClientRect().top).toBeCloseTo(header.getBoundingClientRect().top, 1);

    // 2 tabs: strip visible, controls move below the tab strip and stay aligned with header
    await act(() => {
      useChatTabStore.getState().openInNewTab(target2);
    });
    const strip = screen.container.querySelector<HTMLElement>("[data-chat-tab-strip]")!;
    expect(strip).not.toBeNull();
    const stripRect = strip.getBoundingClientRect();
    const headerRect = header.getBoundingClientRect();
    const controlsRect = controls.getBoundingClientRect();
    expect(stripRect.height).toBeGreaterThan(0);
    expect(controlsRect.top).toBeCloseTo(stripRect.bottom, 1);
    expect(controlsRect.top).toBeCloseTo(headerRect.top, 1);
    expect(controlsRect.height).toBeCloseTo(headerRect.height, 1);
  });
});
