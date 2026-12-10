import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type {
  ThreadPendingApproval,
  ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  EnvironmentId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts";
import { Atom, AtomRegistry } from "effect/reactivity";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { act, render } from "../../../test/render";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import type { RawThreadApproval, RawThreadUserInput } from "./approvalQueue.logic";
import {
  CATCH_UP_LEFT_SHELF_DEFAULT_HEIGHT_PERCENT,
  CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH,
  useCatchUpStore,
} from "./catchUpStore";

const ENV_MAC = EnvironmentId.make("env-mac");
const PROJ_ALPHA = ProjectId.make("proj-alpha");
const PROJ_BETA = ProjectId.make("proj-beta");
const ALPHA_GROUP_KEY = "group:proj-alpha";
const BETA_GROUP_KEY = "group:proj-beta";

const mockState = vi.hoisted(() => ({
  threadsAtom: null as unknown as Atom.Writable<ReadonlyArray<EnvironmentThreadShell>>,
  projectsAtom: null as unknown as Atom.Writable<ReadonlyArray<EnvironmentProject>>,
  projectConfigsReadyAtom: null as unknown as Atom.Writable<boolean>,
  identitiesAtom: null as unknown as Atom.Writable<
    ReadonlyArray<{ readonly environmentId: EnvironmentId; readonly label: string }>
  >,
  rawApprovalsAtom: null as unknown as Atom.Writable<ReadonlyArray<RawThreadApproval>>,
  rawUserInputsAtom: null as unknown as Atom.Writable<ReadonlyArray<RawThreadUserInput>>,
  keybindingsAtom: null as unknown as Atom.Atom<unknown>,
  projectGroups: [] as ReadonlyArray<SidebarProjectSnapshot>,
  settleThread: vi.fn(async () => undefined),
  unsettleThread: vi.fn(async () => undefined),
  markThreadUnread: vi.fn(),
  acknowledgeThreadWoke: vi.fn(),
}));

vi.mock(import("../ChatMarkdown"), () => ({
  default: (({ text }: { readonly text: string }) => <div>{text}</div>) as never,
}));

vi.mock(import("../Sidebar"), async () => {
  const { CatchUpLeftShelf, useCatchUpLeftFocusActive } = await import("./CatchUpSheet");
  return {
    default: () => {
      const leftFocusActive = useCatchUpLeftFocusActive();
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          <CatchUpLeftShelf />
          {!leftFocusActive ? (
            <div data-testid="mock-raw-threads" className="min-h-0 flex-1">
              Raw threads
            </div>
          ) : null}
        </div>
      );
    },
  } as never;
});

vi.mock(import("../../state/threads"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentThreadShells: {
      ...actual.environmentThreadShells,
      get navigationThreadShellsAtom() {
        return mockState.threadsAtom;
      },
      get threadShellsAtom() {
        return mockState.threadsAtom;
      },
    } as never,
    threadEnvironment: {
      ...actual.threadEnvironment,
      respondToApproval: {} as never,
      respondToUserInput: {} as never,
    } as never,
  };
});

vi.mock(import("../../state/projects"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentProjects: {
      ...actual.environmentProjects,
      get projectsAtom() {
        return mockState.projectsAtom;
      },
      get projectConfigsReadyAtom() {
        return mockState.projectConfigsReadyAtom;
      },
    } as never,
  };
});

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useAllEnvironmentProjectSnapshotsReady: () => true,
}));

vi.mock(import("../../state/presentation"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentSummaries: {
      ...actual.environmentSummaries,
      get identitiesAtom() {
        return mockState.identitiesAtom;
      },
    } as never,
  };
});

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const { Atom: ReactivityAtom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  mockState.keybindingsAtom = ReactivityAtom.make(compileResolvedKeybindingsConfig([]));
  return {
    ...actual,
    primaryServerKeybindingsAtom: mockState.keybindingsAtom,
  } as never;
});

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));

vi.mock(import("../../state/use-atom-command"), () => ({
  useAtomCommand: (() =>
    vi.fn(async () => ({ _tag: "Success" as const, value: undefined }))) as never,
}));

vi.mock(import("../../hooks/useSidebarProjectGroups"), () => ({
  useSidebarProjectGroups: () => [...mockState.projectGroups],
}));

vi.mock(import("../../hooks/useThreadActions"), () => ({
  useAcknowledgeThreadWoke: () => mockState.acknowledgeThreadWoke,
  useThreadActions: (() => ({
    markThreadUnread: mockState.markThreadUnread,
    settleThread: mockState.settleThread,
    unsettleThread: mockState.unsettleThread,
  })) as never,
}));

vi.mock(import("../../hooks/useNowMinute"), () => ({
  useNowMinute: () => "2026-12-08T12:00:00.000Z",
}));

vi.mock(import("./catchUpRecaps"), () => ({
  useCatchUpRecap: () => ({ status: "idle" as const, recap: null }),
}));

vi.mock(import("./approvalQueueAtoms"), async () => {
  const { Atom: ReactivityAtom } = await import("effect/reactivity");
  mockState.rawApprovalsAtom = ReactivityAtom.make<ReadonlyArray<RawThreadApproval>>([]).pipe(
    ReactivityAtom.keepAlive,
  );
  mockState.rawUserInputsAtom = ReactivityAtom.make<ReadonlyArray<RawThreadUserInput>>([]).pipe(
    ReactivityAtom.keepAlive,
  );
  return {
    allPendingApprovalsAtom: mockState.rawApprovalsAtom,
    allPendingUserInputsAtom: mockState.rawUserInputsAtom,
  };
});

import { AppSidebarLayout } from "../AppSidebarLayout";
import { CatchUpSheetHost } from "./CatchUpSheet";

function makeProject(id: ProjectId, title: string): EnvironmentProject {
  return {
    environmentId: ENV_MAC,
    id,
    title,
    workspaceRoot: `/workspace/${id}`,
    createdAt: "2026-12-08T10:00:00.000Z",
    updatedAt: "2026-12-08T10:00:00.000Z",
    archivedAt: null,
  } as unknown as EnvironmentProject;
}

function makeProjectGroup(projectKey: string, project: EnvironmentProject): SidebarProjectSnapshot {
  return {
    projectKey,
    displayName: project.title,
    archived: false,
    memberProjectRefs: [{ environmentId: project.environmentId, projectId: project.id }],
    memberProjects: [project],
  } as unknown as SidebarProjectSnapshot;
}

function makeThread(
  overrides: Omit<Partial<EnvironmentThreadShell>, "id"> & {
    readonly id: string;
    readonly projectId: ProjectId;
    readonly title: string;
  },
): EnvironmentThreadShell {
  return {
    environmentId: ENV_MAC,
    providerInstanceId: ProviderInstanceId.make("codex"),
    modelSelection: { provider: "codex", model: "gpt-6.2-sol" },
    runtimeMode: "auto",
    interactionMode: "default",
    branch: "main",
    worktreePath: null,
    lineage: { parentThreadId: null, kind: "root" },
    forkedFrom: null,
    linkOrigin: null,
    delegatedFrom: null,
    handoff: null,
    workflowRun: null,
    activeProviderThreadId: null,
    latestRun: {
      runId: RunId.make(`run-${overrides.id}`),
      status: "completed",
      requestedAt: "2026-12-08T11:45:00.000Z",
      startedAt: "2026-12-08T11:45:05.000Z",
      completedAt: "2026-12-08T11:50:00.000Z",
      assistantMessageId: MessageId.make(`msg-${overrides.id}`),
    },
    runtime: null,
    latestUserMessageAt: "2026-12-08T11:45:00.000Z",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    goal: null,
    itemCount: 4,
    visibleItemCount: 4,
    createdAt: "2026-12-08T11:00:00.000Z",
    updatedAt: "2026-12-08T11:50:00.000Z",
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    pullRequests: [],
    linkedPullRequest: null,
    branchPullRequest: null,
    lastVisitedAt: "2026-12-08T11:40:00.000Z",
    deletedAt: null,
    source: {} as EnvironmentThreadShell["source"],
    ...overrides,
    id: ThreadId.make(overrides.id),
  } as unknown as EnvironmentThreadShell;
}

function makeApproval(requestId: string, detail: string): ThreadPendingApproval {
  return {
    requestId: RuntimeRequestId.make(requestId),
    requestKind: "command",
    createdAt: "2026-12-08T11:55:00.000Z",
    detail,
    responseCapability: "live",
  };
}

function makeUserInput(requestId: string, question: string): ThreadPendingUserInput {
  return {
    requestId: RuntimeRequestId.make(requestId),
    createdAt: "2026-12-08T11:56:00.000Z",
    questions: [
      {
        id: "q-1",
        header: "Deploy target",
        question,
        multiSelect: false,
        options: [
          { label: "Staging", description: "Deploy to staging first" },
          { label: "Production", description: "Deploy directly to production" },
        ],
      },
    ],
    responseCapability: "live",
    dismissible: false,
  };
}

function setupFixture() {
  const stack = new DisposableStack();
  window.localStorage.clear();

  const alphaProject = makeProject(PROJ_ALPHA, "Alpha");
  const betaProject = makeProject(PROJ_BETA, "Beta");

  const alphaUnread = makeThread({
    id: "thread-alpha-1",
    projectId: PROJ_ALPHA,
    title: "Alpha Unread Thread",
    updatedAt: "2026-12-08T11:56:00.000Z",
    latestRun: {
      runId: RunId.make("run-alpha-1"),
      status: "completed",
      requestedAt: "2026-12-08T11:50:00.000Z",
      startedAt: "2026-12-08T11:50:05.000Z",
      completedAt: "2026-12-08T11:56:00.000Z",
      assistantMessageId: MessageId.make("msg-alpha-1"),
    },
  });
  const alphaSecond = makeThread({
    id: "thread-alpha-2",
    projectId: PROJ_ALPHA,
    title: "Alpha Second Thread",
    updatedAt: "2026-12-08T09:54:00.000Z",
    lastVisitedAt: "2026-12-08T09:00:00.000Z",
    latestRun: {
      runId: RunId.make("run-alpha-2"),
      status: "completed",
      requestedAt: "2026-12-08T09:48:00.000Z",
      startedAt: "2026-12-08T09:48:05.000Z",
      completedAt: "2026-12-08T09:54:00.000Z",
      assistantMessageId: MessageId.make("msg-alpha-2"),
    },
  });
  const betaUnread = makeThread({
    id: "thread-beta-1",
    projectId: PROJ_BETA,
    title: "Beta Unread Thread",
    updatedAt: "2026-12-08T11:55:00.000Z",
    latestRun: {
      runId: RunId.make("run-beta-1"),
      status: "completed",
      requestedAt: "2026-12-08T11:49:00.000Z",
      startedAt: "2026-12-08T11:49:05.000Z",
      completedAt: "2026-12-08T11:55:00.000Z",
      assistantMessageId: MessageId.make("msg-beta-1"),
    },
  });
  const alphaApprovalThread = makeThread({
    id: "thread-alpha-approval",
    projectId: PROJ_ALPHA,
    title: "Alpha Approval Thread",
    hasPendingApprovals: true,
    updatedAt: "2026-12-08T11:58:00.000Z",
  });
  const betaApprovalThread = makeThread({
    id: "thread-beta-approval",
    projectId: PROJ_BETA,
    title: "Beta Approval Thread",
    hasPendingApprovals: true,
    updatedAt: "2026-12-08T11:57:00.000Z",
  });
  const alphaInputThread = makeThread({
    id: "thread-alpha-input",
    projectId: PROJ_ALPHA,
    title: "Alpha Input Thread",
    hasPendingUserInput: true,
    pendingUserInputAt: "2026-12-08T11:59:00.000Z",
    updatedAt: "2026-12-08T11:59:00.000Z",
  });

  const registry = AtomRegistry.make();
  mockState.threadsAtom = Atom.make<ReadonlyArray<EnvironmentThreadShell>>([
    alphaUnread,
    alphaSecond,
    betaUnread,
    alphaApprovalThread,
    betaApprovalThread,
    alphaInputThread,
  ]);
  mockState.projectsAtom = Atom.make<ReadonlyArray<EnvironmentProject>>([
    alphaProject,
    betaProject,
  ]);
  mockState.projectConfigsReadyAtom = Atom.make(true);
  mockState.identitiesAtom = Atom.make<
    ReadonlyArray<{ readonly environmentId: EnvironmentId; readonly label: string }>
  >([{ environmentId: ENV_MAC, label: "MacBook" }]);
  registry.set(mockState.rawApprovalsAtom, [
    {
      thread: alphaApprovalThread,
      approval: makeApproval("req-alpha", "pnpm test alpha"),
    },
    {
      thread: betaApprovalThread,
      approval: makeApproval("req-beta", "pnpm test beta"),
    },
  ]);
  registry.set(mockState.rawUserInputsAtom, [
    {
      thread: alphaInputThread,
      userInput: makeUserInput("req-input-alpha", "Which environment should I target?"),
    },
  ]);
  mockState.projectGroups = [
    makeProjectGroup(ALPHA_GROUP_KEY, alphaProject),
    makeProjectGroup(BETA_GROUP_KEY, betaProject),
  ];
  mockState.settleThread.mockClear();
  mockState.unsettleThread.mockClear();
  mockState.markThreadUnread.mockClear();
  mockState.acknowledgeThreadWoke.mockClear();

  useCatchUpStore.setState({
    open: false,
    view: "queue",
    activeFilters: [],
    collapsedSections: { approvals: false, input: false, feed: false },
    timeWindow: "all",
    environmentId: "all",
    showDismissed: false,
    dismissedByThreadKey: {},
    dockPlacement: "right",
    leftShelfMode: "full",
    leftShelfHeightPercent: CATCH_UP_LEFT_SHELF_DEFAULT_HEIGHT_PERCENT,
    rightPaneWidth: CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH,
    projectScope: "follow-sidebar",
  });
  useUiStateStore.setState({
    sidebarProjectScopeKeys: [],
    threadLastVisitedAtById: {},
  });

  stack.defer(() => {
    useCatchUpStore.setState({
      open: false,
      view: "queue",
      activeFilters: [],
      collapsedSections: { approvals: false, input: false, feed: false },
      timeWindow: "all",
      environmentId: "all",
      showDismissed: false,
      dismissedByThreadKey: {},
      dockPlacement: "right",
      rightPaneWidth: CATCH_UP_RIGHT_PANE_DEFAULT_WIDTH,
      projectScope: "follow-sidebar",
    });
    useUiStateStore.setState({
      sidebarProjectScopeKeys: [],
      threadLastVisitedAtById: {},
    });
    window.localStorage.clear();
  });

  return {
    registry,
    [Symbol.dispose]: () => stack.dispose(),
  };
}

describe("Catch-Up dockable & project-scoped UI", () => {
  it("renders a non-blocking docked right pane with container-scoped triage and stays open on navigation", async () => {
    await page.viewport(1280, 800);
    using fixture = setupFixture();

    await using screen = await render(
      <RegistryContext.Provider value={fixture.registry}>
        <AppSidebarLayout>
          <main className="flex min-w-0 flex-1 flex-col p-4">
            <textarea aria-label="Chat composer" />
          </main>
        </AppSidebarLayout>
        <CatchUpSheetHost />
      </RegistryContext.Provider>,
    );

    const sidebarWrapper = screen.container.querySelector<HTMLElement>(
      '[data-slot="sidebar-wrapper"]',
    )!;
    expect(sidebarWrapper.style.getPropertyValue("--catch-up-right-pane-width")).toBe("0px");
    expect(document.documentElement.style.getPropertyValue("--catch-up-right-pane-width")).toBe(
      "0px",
    );

    await act(() => {
      useCatchUpStore.getState().openCatchUp();
    });

    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-slot="catch-up-right-pane"]')).not.toBeNull();
      expect(sidebarWrapper.style.getPropertyValue("--catch-up-right-pane-width")).toBe("420px");
      expect(document.documentElement.style.getPropertyValue("--catch-up-right-pane-width")).toBe(
        "420px",
      );
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    // Single scroll view renders separated collapsible sections in order: Approvals -> Needs input -> Feed.
    expect(
      screen.container.querySelector('[data-slot="catch-up-section-header-approvals"]'),
    ).not.toBeNull();
    expect(
      screen.container.querySelector('[data-slot="catch-up-section-header-input"]'),
    ).not.toBeNull();
    expect(
      screen.container.querySelector('[data-slot="catch-up-section-header-feed"]'),
    ).not.toBeNull();
    expect(screen.container.querySelectorAll('[data-needs-you-kind="approval"]').length).toBe(2);
    expect(screen.container.querySelectorAll('[data-needs-you-kind="input"]').length).toBe(1);

    // Collapsing the Needs input section hides its cards while keeping Approvals and Feed visible.
    await userEvent.click(screen.getByTestId("catch-up-section-toggle-input"));
    await vi.waitFor(() => {
      expect(screen.container.querySelectorAll('[data-needs-you-kind="input"]').length).toBe(0);
      expect(screen.container.querySelectorAll('[data-needs-you-kind="approval"]').length).toBe(2);
    });
    await userEvent.click(screen.getByTestId("catch-up-section-toggle-input"));
    await vi.waitFor(() => {
      expect(screen.container.querySelectorAll('[data-needs-you-kind="input"]').length).toBe(1);
    });

    // Chip bar renders in Option B order and disables chips with 0 events (Failed = 0 here).
    const failedChip = screen.container.querySelector<HTMLButtonElement>(
      '[data-testid="catch-up-chip-failed"]',
    )!;
    expect(failedChip.disabled).toBe(true);

    const initialRowCount = screen.container.querySelectorAll('[data-slot="catch-up-row"]').length;
    expect(initialRowCount).toBe(3);

    const composer = screen.getByRole("textbox", { name: "Chat composer" });
    await userEvent.click(composer);
    await userEvent.type(composer, "jkem ");

    await expect.element(composer).toHaveValue("jkem ");
    expect(mockState.acknowledgeThreadWoke).not.toHaveBeenCalled();
    expect(mockState.settleThread).not.toHaveBeenCalled();
    expect(screen.container.querySelectorAll('[data-slot="catch-up-row"]').length).toBe(
      initialRowCount,
    );

    // Row actions follow sidebar conventions: Mark as read + Settle thread, no Dismiss button.
    expect(screen.container.querySelector('[aria-label="Dismiss from catch-up"]')).toBeNull();
    expect(screen.container.querySelectorAll('[aria-label="Mark as read"]').length).toBe(
      initialRowCount,
    );
    expect(screen.container.querySelectorAll('[aria-label="Settle thread"]').length).toBe(
      initialRowCount,
    );

    const surface = screen.container.querySelector<HTMLElement>('[data-slot="catch-up-surface"]')!;
    surface.focus();
    await userEvent.keyboard("m");

    await vi.waitFor(() => {
      expect(mockState.acknowledgeThreadWoke).toHaveBeenCalledTimes(1);
    });

    // Clicking the row container (outside the title button) opens the thread.
    const row = screen.container.querySelector<HTMLElement>(
      '[data-catch-up-row="env-mac:thread-beta-1"]',
    )!;
    await userEvent.click(row);

    await vi.waitFor(() => {
      expect(screen.router?.state.location.pathname).toBe("/env-mac/thread-beta-1");
    });
    expect(useCatchUpStore.getState().open).toBe(true);
    expect(screen.container.querySelector('[data-slot="catch-up-right-pane"]')).not.toBeNull();

    // Scroll to top button appears once scrolled down and returns scrollTop to 0 when clicked.
    await page.viewport(1280, 360);
    const scroller = screen.container.querySelector<HTMLElement>(
      '[data-slot="catch-up-scroll-container"]',
    )!;
    expect(screen.container.querySelector('[data-testid="catch-up-scroll-to-top"]')).toBeNull();
    await act(() => {
      scroller.scrollTop = 240;
      scroller.dispatchEvent(new Event("scroll"));
    });
    await expect.element(screen.getByTestId("catch-up-scroll-to-top")).toBeVisible();
    await userEvent.click(screen.getByTestId("catch-up-scroll-to-top"));
    await vi.waitFor(() => {
      expect(scroller.scrollTop).toBe(0);
      expect(screen.container.querySelector('[data-testid="catch-up-scroll-to-top"]')).toBeNull();
    });
    await page.viewport(1280, 800);

    // Clicking the Unread chip hides the Approvals and Needs input sections and isolates unread rows.
    await userEvent.click(screen.getByTestId("catch-up-chip-unread"));
    await vi.waitFor(() => {
      expect(
        screen.container.querySelector('[data-slot="catch-up-section-header-approvals"]'),
      ).toBeNull();
      expect(
        screen.container.querySelector('[data-slot="catch-up-section-header-input"]'),
      ).toBeNull();
      expect(screen.container.querySelectorAll('[data-slot="catch-up-row"]').length).toBe(
        initialRowCount,
      );
    });

    // Pressing Escape while inside the docked pane closes it.
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => {
      expect(useCatchUpStore.getState().open).toBe(false);
      expect(screen.container.querySelector('[data-slot="catch-up-right-pane"]')).toBeNull();
      expect(sidebarWrapper.style.getPropertyValue("--catch-up-right-pane-width")).toBe("0px");
    });
  });

  it("toggles dock placement between the right pane and the left sidebar shelf while preserving filters", async () => {
    await page.viewport(1280, 800);
    using fixture = setupFixture();

    await using screen = await render(
      <RegistryContext.Provider value={fixture.registry}>
        <AppSidebarLayout>
          <main className="flex min-w-0 flex-1 flex-col p-4" />
        </AppSidebarLayout>
        <CatchUpSheetHost />
      </RegistryContext.Provider>,
    );

    const sidebarWrapper = screen.container.querySelector<HTMLElement>(
      '[data-slot="sidebar-wrapper"]',
    )!;

    await act(() => {
      useCatchUpStore.getState().openCatchUp({ view: "queue", filters: ["needs-you"] });
    });

    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-slot="catch-up-right-pane"]')).not.toBeNull();
      expect(screen.container.querySelector('[data-slot="catch-up-left-shelf"]')).toBeNull();
      expect(sidebarWrapper.style.getPropertyValue("--catch-up-right-pane-width")).toBe("420px");
    });

    // Collapse the desktop sidebar first, then dock right -> left to verify it auto-expands.
    await userEvent.click(screen.getByRole("button", { name: "Toggle main sidebar" }));
    await vi.waitFor(() => {
      expect(sidebarWrapper.getAttribute("data-sidebar-state")).toBe("collapsed");
    });

    await userEvent.click(screen.getByTestId("catch-up-dock-toggle"));

    await vi.waitFor(() => {
      expect(useCatchUpStore.getState().dockPlacement).toBe("left");
      expect(useCatchUpStore.getState().activeFilters).toEqual(["needs-you"]);
      expect(sidebarWrapper.getAttribute("data-sidebar-state")).toBe("expanded");
      expect(sidebarWrapper.style.getPropertyValue("--catch-up-right-pane-width")).toBe("0px");
      expect(screen.container.querySelector('[data-slot="catch-up-right-pane"]')).toBeNull();
      expect(screen.container.querySelector('[data-slot="catch-up-left-shelf"]')).not.toBeNull();
    });

    const leftShelf = screen.container.querySelector<HTMLElement>(
      '[data-slot="catch-up-left-shelf"]',
    )!;
    await expect
      .element(screen.getByRole("button", { name: "Alpha Approval Thread" }))
      .toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Alpha Input Thread" })).toBeVisible();
    expect(leftShelf.scrollWidth).toBeLessThanOrEqual(leftShelf.clientWidth);

    // Default left-docked mode is full focus: raw threads are hidden and the bottom Threads bar toggles split mode.
    expect(leftShelf.getAttribute("data-left-shelf-mode")).toBe("full");
    expect(screen.container.querySelector('[data-testid="mock-raw-threads"]')).toBeNull();
    await userEvent.click(screen.getByTestId("catch-up-show-threads-bar"));

    await vi.waitFor(() => {
      expect(useCatchUpStore.getState().leftShelfMode).toBe("split");
      expect(screen.container.querySelector('[data-testid="mock-raw-threads"]')).not.toBeNull();
      expect(
        screen.container.querySelector('[data-testid="catch-up-left-split-handle"]'),
      ).not.toBeNull();
    });

    // Horizontal resize handle adjusts split height percent and double-click resets to 50%.
    const splitHandle = screen.container.querySelector<HTMLElement>(
      '[data-testid="catch-up-left-split-handle"]',
    )!;
    splitHandle.focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await vi.waitFor(() => {
      expect(useCatchUpStore.getState().leftShelfHeightPercent).toBe(60);
    });
    await userEvent.dblClick(screen.getByTestId("catch-up-left-split-handle"));
    await vi.waitFor(() => {
      expect(useCatchUpStore.getState().leftShelfHeightPercent).toBe(50);
    });

    // Header focus toggle switches back to full focus mode.
    await userEvent.click(screen.getByTestId("catch-up-left-mode-toggle"));
    await vi.waitFor(() => {
      expect(useCatchUpStore.getState().leftShelfMode).toBe("full");
      expect(screen.container.querySelector('[data-testid="mock-raw-threads"]')).toBeNull();
    });

    // Close, collapse sidebar, and reopen directly while docked left to verify universal auto-expand.
    await act(() => {
      useCatchUpStore.getState().closeCatchUp();
    });
    await userEvent.click(screen.getByRole("button", { name: "Toggle main sidebar" }));
    await vi.waitFor(() => {
      expect(sidebarWrapper.getAttribute("data-sidebar-state")).toBe("collapsed");
      expect(screen.container.querySelector('[data-slot="catch-up-left-shelf"]')).toBeNull();
    });

    await act(() => {
      useCatchUpStore.getState().openCatchUp();
    });
    await vi.waitFor(() => {
      expect(sidebarWrapper.getAttribute("data-sidebar-state")).toBe("expanded");
      expect(screen.container.querySelector('[data-slot="catch-up-left-shelf"]')).not.toBeNull();
    });

    // Narrow viewports fall back to the mobile sheet even when desktop dockPlacement is "left".
    await page.viewport(375, 800);
    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-slot="catch-up-left-shelf"]')).toBeNull();
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    });

    await page.viewport(1280, 800);
    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-slot="catch-up-left-shelf"]')).not.toBeNull();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    await userEvent.click(screen.getByTestId("catch-up-dock-toggle"));

    await vi.waitFor(() => {
      expect(useCatchUpStore.getState().dockPlacement).toBe("right");
      expect(useCatchUpStore.getState().activeFilters).toEqual(["needs-you"]);
      expect(sidebarWrapper.style.getPropertyValue("--catch-up-right-pane-width")).toBe("420px");
      expect(screen.container.querySelector('[data-slot="catch-up-right-pane"]')).not.toBeNull();
      expect(screen.container.querySelector('[data-slot="catch-up-left-shelf"]')).toBeNull();
    });
  });

  it("scopes both Needs You and feed items to the active sidebar project and allows showing all projects", async () => {
    await page.viewport(1280, 800);
    using fixture = setupFixture();

    useUiStateStore.setState({ sidebarProjectScopeKeys: [ALPHA_GROUP_KEY] });

    await using screen = await render(
      <RegistryContext.Provider value={fixture.registry}>
        <AppSidebarLayout>
          <main className="flex min-w-0 flex-1 flex-col p-4" />
        </AppSidebarLayout>
        <CatchUpSheetHost />
      </RegistryContext.Provider>,
    );

    await act(() => {
      useCatchUpStore.getState().openCatchUp({ view: "queue", filters: [] });
    });

    await expect.element(screen.getByRole("button", { name: "Alpha Unread Thread" })).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Alpha Approval Thread" }))
      .toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Alpha Input Thread" })).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Beta Unread Thread" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Beta Approval Thread" }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByTestId("catch-up-hidden-scope-bar")).toBeVisible();
    const projectScopeToggle = screen.getByTestId("catch-up-project-scope-trigger");
    await expect.element(projectScopeToggle).toHaveTextContent("Alpha");
    await expect.element(projectScopeToggle).toHaveAttribute("aria-pressed", "true");

    // Clicking the project scope button directly toggles to All projects in one click.
    await userEvent.click(projectScopeToggle);

    await expect
      .element(screen.getByRole("button", { name: "Beta Approval Thread" }))
      .toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Beta Unread Thread" })).toBeVisible();
    await expect.element(screen.getByTestId("catch-up-hidden-scope-bar")).not.toBeInTheDocument();
    await expect.element(projectScopeToggle).toHaveTextContent("All projects");
    await expect.element(projectScopeToggle).toHaveAttribute("aria-pressed", "false");
    expect(useCatchUpStore.getState().projectScope).toBe("all");

    // Clicking again toggles back to the sidebar project filter.
    await userEvent.click(projectScopeToggle);
    await expect.element(projectScopeToggle).toHaveTextContent("Alpha");
    await expect.element(projectScopeToggle).toHaveAttribute("aria-pressed", "true");
    await expect.element(screen.getByTestId("catch-up-hidden-scope-bar")).toBeVisible();
    expect(useCatchUpStore.getState().projectScope).toBe("follow-sidebar");

    // Hidden scope bar's "Show all" action still switches to All projects as well.
    await userEvent.click(
      screen.getByTestId("catch-up-hidden-scope-bar").getByRole("button", {
        name: "Show all",
      }),
    );

    await expect
      .element(screen.getByRole("button", { name: "Beta Approval Thread" }))
      .toBeVisible();
    await expect.element(screen.getByTestId("catch-up-hidden-scope-bar")).not.toBeInTheDocument();
    expect(useCatchUpStore.getState().projectScope).toBe("all");
  });

  it("marks unread threads older than a chosen threshold via the Mark all read dropdown", async () => {
    await page.viewport(1280, 800);
    using fixture = setupFixture();

    await using screen = await render(
      <RegistryContext.Provider value={fixture.registry}>
        <AppSidebarLayout>
          <main className="flex min-w-0 flex-1 flex-col p-4" />
        </AppSidebarLayout>
        <CatchUpSheetHost />
      </RegistryContext.Provider>,
    );

    await act(() => {
      useCatchUpStore.getState().openCatchUp({ view: "queue", filters: [] });
    });

    await userEvent.click(screen.getByTestId("catch-up-mark-read-trigger"));

    await expect
      .element(page.getByTestId("catch-up-mark-read-all"))
      .toHaveTextContent("Mark all visible read3");
    await expect
      .element(page.getByTestId("catch-up-mark-read-1h"))
      .toHaveTextContent("Older than 1 hour1");
    await expect
      .element(page.getByTestId("catch-up-mark-read-24h"))
      .toHaveAttribute("aria-disabled", "true");

    await userEvent.click(page.getByTestId("catch-up-mark-read-1h"));

    expect(mockState.acknowledgeThreadWoke).toHaveBeenCalledTimes(1);
    expect(mockState.acknowledgeThreadWoke).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: "thread-alpha-2" }),
      expect.any(String),
    );
  });
});
