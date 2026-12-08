import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { BellIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { SidebarHeaderIconButton } from "~/components/sidebar/SidebarThreadHeader";
import { isMacPlatform } from "~/lib/utils";
import { environmentThreadShells } from "~/state/threads";
import { useUiStateStore } from "~/uiStateStore";
import { deriveCatchUpQueue } from "./catchUpQueue.logic";
import { useCatchUpStore } from "./catchUpStore";

export function CatchUpButton() {
  const gt = useGT();
  const openCatchUp = useCatchUpStore((state) => state.openCatchUp);
  const dismissedByThreadKey = useCatchUpStore((state) => state.dismissedByThreadKey);
  const threads = useAtomValue(environmentThreadShells.navigationThreadShellsAtom);
  const localVisitedAtByKey = useUiStateStore((state) => state.threadLastVisitedAtById);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep snooze expiration watermark fresh for the badge count
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const summary = deriveCatchUpQueue({
    threads,
    nowMs,
    mode: "unread",
    timeWindow: "all",
    environmentId: "all",
    showDismissed: false,
    localVisitedAtByKey,
    dismissedByThreadKey,
  });

  const shortcut = isMacPlatform(navigator.platform) ? "⌘⇧U" : "Ctrl+Shift+U";
  const count = summary.unreadCount;
  const label = count > 0 ? gt`Catch-Up Queue (${{ count }} unread)` : gt`Catch-Up Queue`;
  const tooltip = `${label} (${shortcut})`;

  return (
    <SidebarHeaderIconButton
      label={label}
      tooltip={tooltip}
      data-testid="catch-up-queue-trigger"
      onClick={() => openCatchUp()}
    >
      <BellIcon />
      {count > 0 ? (
        <span
          aria-hidden
          className="pointer-events-none absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-3xs font-semibold leading-none text-primary-foreground tabular-nums"
        >
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </SidebarHeaderIconButton>
  );
}
