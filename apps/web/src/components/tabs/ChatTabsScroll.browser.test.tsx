import { EnvironmentId, MessageId } from "@t3tools/contracts";
import { type LegendListRef } from "@legendapp/list/react";
import { useEffect, useRef, useState, type ComponentProps, type RefObject } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { act, render } from "../../../test/render";
import { MessagesTimeline } from "../chat/MessagesTimeline";
import { TimelineViewScopeContext } from "../chat/timelineViewScope";
import { useTimelineFollow } from "../chat/useTimelineFollow";

const ENVIRONMENT_ID = EnvironmentId.make("env-1");
const ROUTE_THREAD_KEY = "env-1:thread-1";
const CREATED_AT = "2026-03-17T19:12:28.000Z";

type TimelineProps = ComponentProps<typeof MessagesTimeline>;
type Entry = TimelineProps["timelineEntries"][number];

function makeMessages(count: number): Entry[] {
  const paragraph =
    "Long message body line to ensure each timeline row takes substantial vertical height in the viewport.\n\nSecond paragraph so scrolling across turns has plenty of overflow.";
  return Array.from({ length: count }, (_, index) => {
    const id = `tab-scroll-msg-${index}`;
    return {
      id: `entry-${id}`,
      kind: "message",
      createdAt: CREATED_AT,
      message: {
        id: MessageId.make(id),
        role: index % 2 === 0 ? "user" : "assistant",
        text: `Turn ${index}: ${paragraph}`,
        runId: null,
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
        streaming: false,
      },
    };
  });
}

function makeStaticProps(): Omit<
  TimelineProps,
  | "timelineEntries"
  | "listRef"
  | "routeThreadKey"
  | "displayThreadKey"
  | "liveFollowEnabled"
  | "onIsAtEndChange"
  | "onViewportAttach"
  | "anchorMessageId"
  | "onAnchorReady"
  | "onAnchorSizeChanged"
> {
  return {
    isWorking: false,
    latestRun: null,
    turnDiffSummaries: [],
    runs: [],
    onOpenThread: () => {},
    onForkFromRun: async () => {},
    supportsConversationRollback: false,
    onRevertToTurnCount: () => {},
    isRevertingCheckpoint: false,
    onImageExpand: () => {},
    activeThreadEnvironmentId: ENVIRONMENT_ID,
    markdownCwd: undefined,
    resolvedTheme: "light",
    timestampFormat: "locale",
    workspaceRoot: undefined,
    contentInsetEndAdjustment: 0,
    emptyPlaceholderInset: 0,
  };
}

interface ScopedTimelineApi {
  readonly anchorNewTurn: (messageId: MessageId) => void;
}

function ScopedTimelinePane({
  entries,
  routeThreadKey,
  onMount,
  apiRef,
}: {
  readonly entries: ReadonlyArray<Entry>;
  readonly routeThreadKey: string;
  readonly onMount: () => void;
  readonly apiRef?: RefObject<ScopedTimelineApi | null>;
}) {
  const [staticProps] = useState(makeStaticProps);
  const listRef = useRef<LegendListRef | null>(null);
  const [timelineAnchor, setTimelineAnchor] = useState<{
    readonly threadKey: string | null;
    readonly messageId: MessageId | null;
  }>({ threadKey: routeThreadKey, messageId: null });
  const timelineAnchorMessageId =
    timelineAnchor.threadKey === routeThreadKey ? timelineAnchor.messageId : null;
  useEffect(() => {
    onMount();
  }, [onMount]);
  const follow = useTimelineFollow({
    legendListRef: listRef,
    composerTimelineInset: 0,
    routeThreadKey,
    activeThreadKey: routeThreadKey,
    isServerThread: false,
    serverProjection: null,
    threadStatus: "live",
    activeActivityRun: null,
    activeRunningTurnId: null,
    timelineEntries: entries,
    timelineAnchorMessageId,
    setTimelineAnchor,
  });
  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = {
      anchorNewTurn: (messageId) => follow.anchorNewTurn(routeThreadKey, messageId),
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef, follow, routeThreadKey]);
  return (
    <div
      className="relative flex h-[300px] w-[640px] flex-col"
      data-testid="timeline-pane"
      data-live-follow={String(follow.timelineLiveFollowEnabled)}
      data-anchor-message-id={timelineAnchorMessageId ?? ""}
    >
      <MessagesTimeline
        {...staticProps}
        listRef={listRef}
        routeThreadKey={routeThreadKey}
        displayThreadKey={routeThreadKey}
        timelineEntries={entries}
        liveFollowEnabled={follow.timelineLiveFollowEnabled}
        anchorMessageId={timelineAnchorMessageId}
        onAnchorReady={follow.onTimelineAnchorReadyStable}
        onAnchorSizeChanged={follow.onTimelineAnchorSizeChangedStable}
        onIsAtEndChange={follow.onIsAtEndChangeStable}
        onViewportAttach={follow.attachTimelineViewport}
      />
    </div>
  );
}

function ScopedTimelineHarness({
  activeTabId,
  entries,
  onMount,
  apiRef,
}: {
  readonly activeTabId: string;
  readonly entries: ReadonlyArray<Entry>;
  readonly onMount: () => void;
  readonly apiRef?: RefObject<ScopedTimelineApi | null>;
}) {
  return (
    <TimelineViewScopeContext value={activeTabId}>
      <ScopedTimelinePane
        entries={entries}
        routeThreadKey={ROUTE_THREAD_KEY}
        onMount={onMount}
        {...(apiRef ? { apiRef } : {})}
      />
    </TimelineViewScopeContext>
  );
}

describe("ChatTabs independent timeline scroll per tab", () => {
  it("preserves independent scroll and follow state across duplicate tabs of the same thread without remounting", async () => {
    const entries = makeMessages(28);
    let mountCount = 0;
    const onMount = () => {
      mountCount += 1;
    };
    const container = document.createElement("div");
    container.style.cssText = "height: 300px; width: 640px; display: flex; flex-direction: column;";

    await using screen = await render(
      <ScopedTimelineHarness activeTabId="tab-a" entries={entries} onMount={onMount} />,
      { container },
    );

    const pane = screen.getByTestId("timeline-pane");
    const viewport = container.querySelector<HTMLElement>(".messages-timeline-scroll");
    expect(viewport).not.toBeNull();
    const scrollNode = viewport!;
    const distanceFromEnd = () =>
      scrollNode.scrollHeight - scrollNode.clientHeight - scrollNode.scrollTop;

    // Tab A starts following the live end and scrolled near bottom.
    expect(mountCount).toBe(1);
    await expect.element(pane).toHaveAttribute("data-live-follow", "true");
    await vi.waitFor(() => {
      expect(scrollNode.scrollHeight).toBeGreaterThan(scrollNode.clientHeight + 500);
      expect(scrollNode.scrollTop).toBeGreaterThan(400);
      expect(distanceFromEnd()).toBeLessThanOrEqual(4);
    });

    // User scrolls Tab A up near the top so follow releases.
    await act(() => {
      scrollNode.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
      scrollNode.scrollTop = 120;
      scrollNode.dispatchEvent(new Event("scroll"));
    });
    await expect.element(pane).toHaveAttribute("data-live-follow", "false");
    await vi.waitFor(() => {
      expect(Math.abs(scrollNode.scrollTop - 120)).toBeLessThanOrEqual(4);
    });

    // Switch to Tab B on the exact same thread: scrolls to bottom and follows live end.
    await screen.rerender(
      <ScopedTimelineHarness activeTabId="tab-b" entries={entries} onMount={onMount} />,
    );
    expect(mountCount).toBe(1);
    await expect.element(pane).toHaveAttribute("data-live-follow", "true");
    await vi.waitFor(() => {
      expect(scrollNode.scrollTop).toBeGreaterThan(400);
      expect(distanceFromEnd()).toBeLessThanOrEqual(4);
    });

    // Switch back to Tab A: restores near scrollTop = 120 and liveFollowEnabled === false.
    await screen.rerender(
      <ScopedTimelineHarness activeTabId="tab-a" entries={entries} onMount={onMount} />,
    );
    expect(mountCount).toBe(1);
    await expect.element(pane).toHaveAttribute("data-live-follow", "false");
    await vi.waitFor(() => {
      expect(Math.abs(scrollNode.scrollTop - 120)).toBeLessThanOrEqual(24);
      expect(distanceFromEnd()).toBeGreaterThan(300);
    });

    // Switch back to Tab B: still at the bottom and following live end (without ever scrolling on Tab B).
    await screen.rerender(
      <ScopedTimelineHarness activeTabId="tab-b" entries={entries} onMount={onMount} />,
    );
    expect(mountCount).toBe(1);
    await expect.element(pane).toHaveAttribute("data-live-follow", "true");
    await vi.waitFor(() => {
      expect(scrollNode.scrollTop).toBeGreaterThan(400);
      expect(distanceFromEnd()).toBeLessThanOrEqual(4);
    });
  });

  it("cancels Tab A's active send-anchor on tab switch so Tab B keeps its own scroll position", async () => {
    const initialEntries = makeMessages(28);
    const apiRef: RefObject<ScopedTimelineApi | null> = { current: null };
    const onMount = () => {};
    const container = document.createElement("div");
    container.style.cssText = "height: 300px; width: 640px; display: flex; flex-direction: column;";

    await using screen = await render(
      <ScopedTimelineHarness
        activeTabId="tab-anchor-b"
        entries={initialEntries}
        onMount={onMount}
        apiRef={apiRef}
      />,
      { container },
    );

    const pane = screen.getByTestId("timeline-pane");
    const viewport = container.querySelector<HTMLElement>(".messages-timeline-scroll");
    expect(viewport).not.toBeNull();
    const scrollNode = viewport!;
    const distanceFromEnd = () =>
      scrollNode.scrollHeight - scrollNode.clientHeight - scrollNode.scrollTop;

    await vi.waitFor(() => {
      expect(scrollNode.scrollHeight).toBeGreaterThan(scrollNode.clientHeight + 500);
      expect(distanceFromEnd()).toBeLessThanOrEqual(4);
    });

    // Park Tab B near the top (scrolled away from live end).
    await act(() => {
      scrollNode.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
      scrollNode.scrollTop = 120;
      scrollNode.dispatchEvent(new Event("scroll"));
    });
    await expect.element(pane).toHaveAttribute("data-live-follow", "false");
    await vi.waitFor(() => {
      expect(Math.abs(scrollNode.scrollTop - 120)).toBeLessThanOrEqual(4);
    });

    // Switch to Tab A (follows live end at the bottom).
    await screen.rerender(
      <ScopedTimelineHarness
        activeTabId="tab-anchor-a"
        entries={initialEntries}
        onMount={onMount}
        apiRef={apiRef}
      />,
    );
    await expect.element(pane).toHaveAttribute("data-live-follow", "true");
    await vi.waitFor(() => {
      expect(scrollNode.scrollTop).toBeGreaterThan(400);
      expect(distanceFromEnd()).toBeLessThanOrEqual(4);
    });

    // Arm a send-anchor on Tab A for a newly sent user message, then immediately switch to Tab B.
    const sentMessageId = MessageId.make("tab-scroll-msg-sent");
    const nextEntries: Entry[] = [
      ...initialEntries,
      {
        id: `entry-${sentMessageId}`,
        kind: "message",
        createdAt: CREATED_AT,
        message: {
          id: sentMessageId,
          role: "user",
          text: "Newly sent turn from Tab A",
          runId: null,
          createdAt: CREATED_AT,
          updatedAt: CREATED_AT,
          streaming: false,
        },
      },
    ];
    await act(() => {
      apiRef.current?.anchorNewTurn(sentMessageId);
    });
    await screen.rerender(
      <ScopedTimelineHarness
        activeTabId="tab-anchor-a"
        entries={nextEntries}
        onMount={onMount}
        apiRef={apiRef}
      />,
    );
    await expect.element(pane).toHaveAttribute("data-anchor-message-id", sentMessageId);

    // Switch to Tab B while Tab A's send-anchor positioning frames are queued.
    await screen.rerender(
      <ScopedTimelineHarness
        activeTabId="tab-anchor-b"
        entries={nextEntries}
        onMount={onMount}
        apiRef={apiRef}
      />,
    );

    // Tab A's send-anchor must be released and Tab B must stay at its own scroll position (~120).
    await expect.element(pane).toHaveAttribute("data-anchor-message-id", "");
    await expect.element(pane).toHaveAttribute("data-live-follow", "false");
    await vi.waitFor(() => {
      expect(Math.abs(scrollNode.scrollTop - 120)).toBeLessThanOrEqual(24);
      expect(distanceFromEnd()).toBeGreaterThan(300);
    });
  });
});
