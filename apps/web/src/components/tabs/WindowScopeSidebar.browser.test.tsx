import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { DEFAULT_CLIENT_SETTINGS, EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useNowMinute } from "../../hooks/useNowMinute";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import { useThreadRouteTarget } from "../../hooks/useThreadRouteTarget";
import { useProjects, useQuietThreadShells, useServerConfigs } from "../../state/entities";
import {
  useConnectedEnvironmentIds,
  useEnvironmentIdentities,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { useThreadSearch } from "../../state/queries";
import { makeThreadFixture } from "../../test-fixtures";
import type { Project } from "../../types";
import { PERSISTED_STATE_KEY, useUiStateStore } from "../../uiStateStore";
import Sidebar from "../Sidebar";
import { SidebarProvider } from "../ui/sidebar";
import { WINDOW_SCOPE_STORAGE_KEY, useWindowScopeStore } from "./windowScopeStore";

vi.mock("../../state/entities", { spy: true });
vi.mock("../../state/environments", { spy: true });
vi.mock("../../state/queries", { spy: true });
vi.mock("../../hooks/useHandleNewThread", { spy: true });
vi.mock("../../hooks/useNowMinute", { spy: true });
vi.mock("../../hooks/useThreadRouteTarget", { spy: true });
vi.mock("../../state/session", { spy: true });
vi.mock("../../state/use-orchestration-command", { spy: true });
vi.mock("../../localApi", { spy: true });
vi.mock("../../state/terminalSessions", { spy: true });
vi.mock("../../commandPaletteBus", () => ({
  openCommandPalette: vi.fn(),
  isCommandPaletteOpen: () => false,
}));
vi.mock("../sidebar/SidebarChrome", () => ({
  SidebarChromeHeader: () => null,
  SidebarChromeFooter: () => null,
}));

const ENV_WORK = EnvironmentId.make("env-work");
const ENV_LOCAL = EnvironmentId.make("env-local");

function makeProject(environmentId: EnvironmentId, id: string, title: string): Project {
  return {
    id: ProjectId.make(id),
    environmentId,
    title,
    workspaceRoot: `/projects/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}

function makeThread(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  id: string,
  title: string,
): EnvironmentThreadShell {
  return makeThreadFixture({
    environmentId,
    id: ThreadId.make(id),
    projectId,
    title,
  });
}

it("isolates threads, drafts, project picker, and search by window environment scope without mutating localStorage", async () => {
  using stack = new DisposableStack();
  const initialDraftStore = useComposerDraftStore.getState();
  const initialUiState = useUiStateStore.getState();
  const previousSettings = getClientSettings();
  const previousLocalStorageUiState = window.localStorage.getItem(PERSISTED_STATE_KEY);
  const previousSessionWindowScope = window.sessionStorage.getItem(WINDOW_SCOPE_STORAGE_KEY);

  stack.defer(() => {
    useComposerDraftStore.setState(initialDraftStore, true);
    useUiStateStore.setState(initialUiState, true);
    __setClientSettingsForTests(previousSettings);
    if (previousLocalStorageUiState === null) {
      window.localStorage.removeItem(PERSISTED_STATE_KEY);
    } else {
      window.localStorage.setItem(PERSISTED_STATE_KEY, previousLocalStorageUiState);
    }
    if (previousSessionWindowScope === null) {
      window.sessionStorage.removeItem(WINDOW_SCOPE_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(WINDOW_SCOPE_STORAGE_KEY, previousSessionWindowScope);
    }
    useWindowScopeStore.getState().rehydrateForTests("");
  });

  window.sessionStorage.removeItem(WINDOW_SCOPE_STORAGE_KEY);
  const baselineLocalUiState = JSON.stringify({
    projectExpandedById: {},
    projectOrder: [],
    threadLastVisitedAtById: {},
    defaultAdvertisedEndpointKey: null,
    sidebarProjectScopeKeys: [],
    sidebarProjectScopeKey: null,
    pullRequestMergeMethod: "merge",
  });
  window.localStorage.setItem(PERSISTED_STATE_KEY, baselineLocalUiState);
  useUiStateStore.setState({ sidebarProjectScopeKeys: [] });
  useWindowScopeStore.getState().rehydrateForTests("");
  __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);

  const workProject = makeProject(ENV_WORK, "proj-work", "Work Repo");
  const localProject = makeProject(ENV_LOCAL, "proj-local", "Mac Repo");
  const workThread = makeThread(ENV_WORK, workProject.id, "thread-work", "Work VPS thread");
  const localThread = makeThread(ENV_LOCAL, localProject.id, "thread-local", "Local Mac thread");

  useComposerDraftStore.setState({
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  });
  const workDraftId = DraftId.make("draft-work");
  const localDraftId = DraftId.make("draft-local");
  initialDraftStore.setProjectDraftThreadId(
    scopeProjectRef(ENV_WORK, workProject.id),
    workDraftId,
    {
      threadId: ThreadId.make("draft-thread-work"),
      createdAt: "2026-01-03T00:00:00.000Z",
    },
  );
  initialDraftStore.setPrompt(workDraftId, "Work VPS draft");
  initialDraftStore.setProjectDraftThreadId(
    scopeProjectRef(ENV_LOCAL, localProject.id),
    localDraftId,
    {
      threadId: ThreadId.make("draft-thread-local"),
      createdAt: "2026-01-02T00:00:00.000Z",
    },
  );
  initialDraftStore.setPrompt(localDraftId, "Local Mac draft");

  vi.mocked(useNowMinute).mockReturnValue("2026-01-03T00:00");
  vi.mocked(usePrimaryEnvironmentId).mockReturnValue(ENV_LOCAL);
  vi.mocked(useConnectedEnvironmentIds).mockReturnValue([ENV_LOCAL, ENV_WORK]);
  vi.mocked(useEnvironmentIdentities).mockReturnValue([
    { environmentId: ENV_LOCAL, label: "Local Mac" },
    { environmentId: ENV_WORK, label: "Work VPS" },
  ]);
  vi.mocked(useProjects).mockReturnValue([workProject, localProject]);
  vi.mocked(useQuietThreadShells).mockReturnValue([workThread, localThread]);
  vi.mocked(useServerConfigs).mockReturnValue(new Map());
  vi.mocked(useThreadRouteTarget).mockReturnValue(null);
  vi.mocked(useThreadSearch).mockReturnValue({
    matches: [],
    query: "",
    isPending: false,
    isSettled: true,
    failed: false,
  });
  vi.mocked(useHandleNewThread).mockReturnValue({
    activeDraftThread: null,
    activeThread: null,
    defaultProjectRef: scopeProjectRef(ENV_LOCAL, localProject.id),
    defaultProjectFallbackReady: true,
    handleNewThread: vi.fn().mockResolvedValue(null),
    routeDraftId: null,
    routeThreadRef: null,
  });

  const routeReveal = { observedKey: null as string | null, pendingKey: null as string | null };
  await using screen = await render(
    <SidebarProvider>
      <Sidebar routeReveal={routeReveal} />
    </SidebarProvider>,
  );

  // Initially both environments' threads and drafts are visible.
  await expect.element(screen.getByText("Work VPS thread")).toBeVisible();
  await expect.element(screen.getByText("Local Mac thread")).toBeVisible();
  await expect.element(screen.getByText("Work VPS draft")).toBeVisible();
  await expect.element(screen.getByText("Local Mac draft")).toBeVisible();

  // Filter this window to Work VPS via the environment scope picker.
  await userEvent.click(screen.getByRole("button", { name: "Environments" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Work VPS" }));

  await expect.element(screen.getByText("Work VPS thread")).toBeVisible();
  await expect.element(screen.getByText("Work VPS draft")).toBeVisible();
  await expect.element(screen.getByText("Local Mac thread")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Local Mac draft")).not.toBeInTheDocument();

  // Search results and server search hook are scoped to Work VPS only.
  const searchInput = screen.getByRole("combobox", { name: "Search threads" });
  await userEvent.fill(searchInput, "thread");
  const results = screen.getByRole("listbox", { name: "Thread search results" });
  await expect.element(results.getByText("Work VPS thread")).toBeVisible();
  await expect.element(results.getByText("Local Mac thread")).not.toBeInTheDocument();
  expect(vi.mocked(useThreadSearch).mock.lastCall?.[0]).toEqual([ENV_WORK]);
  await userEvent.click(screen.getByRole("button", { name: "Clear thread search" }));

  // Project picker only shows projects in Work VPS, and selecting one writes only to sessionStorage.
  await userEvent.click(screen.getByRole("combobox", { name: "Projects" }));
  await expect.element(page.getByRole("option", { name: "Work Repo" })).toBeVisible();
  await expect.element(page.getByRole("option", { name: "Mac Repo" })).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("option", { name: "Work Repo" }));

  const persistedSessionScope = JSON.parse(
    window.sessionStorage.getItem(WINDOW_SCOPE_STORAGE_KEY) ?? "null",
  );
  expect(persistedSessionScope).toEqual({
    environmentIds: [ENV_WORK],
    projectScopeKeys: expect.arrayContaining([expect.stringContaining("proj-work")]),
  });
  expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual([]);
  expect(window.localStorage.getItem(PERSISTED_STATE_KEY)).toBe(baselineLocalUiState);

  // Viewing a chat tab from an out-of-scope environment/project preserves the window's saved filters.
  vi.mocked(useThreadRouteTarget).mockReturnValue({
    kind: "server",
    threadRef: scopeThreadRef(ENV_LOCAL, localThread.id),
  });
  await screen.rerender(
    <SidebarProvider>
      <Sidebar routeReveal={routeReveal} />
    </SidebarProvider>,
  );
  await expect.element(screen.getByText("Work VPS thread")).toBeVisible();
  await expect.element(screen.getByText("Local Mac thread")).not.toBeInTheDocument();
  expect(useWindowScopeStore.getState().environmentIds).toEqual([ENV_WORK]);
  expect(useWindowScopeStore.getState().projectScopeKeys).toEqual(
    persistedSessionScope.projectScopeKeys,
  );
  expect(JSON.parse(window.sessionStorage.getItem(WINDOW_SCOPE_STORAGE_KEY) ?? "null")).toEqual(
    persistedSessionScope,
  );

  // Clear project scope and switch back to All environments to restore both environments.
  await userEvent.click(screen.getByRole("combobox", { name: /Projects:/ }));
  await userEvent.click(page.getByRole("option", { name: "All projects" }));

  await userEvent.click(screen.getByRole("button", { name: "Environments: Work VPS" }));
  await userEvent.click(page.getByRole("menuitem", { name: "All environments" }));

  await expect.element(screen.getByText("Work VPS thread")).toBeVisible();
  await expect.element(screen.getByText("Local Mac thread")).toBeVisible();
  await expect.element(screen.getByText("Work VPS draft")).toBeVisible();
  await expect.element(screen.getByText("Local Mac draft")).toBeVisible();
  expect(window.localStorage.getItem(PERSISTED_STATE_KEY)).toBe(baselineLocalUiState);
});
