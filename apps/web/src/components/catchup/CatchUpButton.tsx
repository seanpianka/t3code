import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { BellIcon, ShieldQuestionIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { SidebarHeaderIconButton } from "~/components/sidebar/SidebarThreadHeader";
import { isMacPlatform } from "~/lib/utils";
import { environmentThreadShells } from "~/state/threads";
import { useUiStateStore } from "~/uiStateStore";
import { pendingApprovalThreadCountAtom } from "./approvalQueueAtoms";
import { deriveCatchUpQueue } from "./catchUpQueue.logic";
import { useCatchUpStore } from "./catchUpStore";

export function CatchUpButton() {
  const gt = useGT();
  const openCatchUp = useCatchUpStore((state) => state.openCatchUp);
  const dismissedByThreadKey = useCatchUpStore((state) => state.dismissedByThreadKey);
  const threads = useAtomValue(environmentThreadShells.navigationThreadShellsAtom);
  const pendingApprovalCount = useAtomValue(pendingApprovalThreadCountAtom);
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

  const isMac = isMacPlatform(navigator.platform);
  const catchUpShortcut = isMac ? "⌘⇧U" : "Ctrl+Shift+U";
  const approvalsShortcut = isMac ? "⌘⇧Y" : "Ctrl+Shift+Y";
  const count = summary.unreadCount;
  const label = count > 0 ? gt`Catch-Up Queue (${{ count }} unread)` : gt`Catch-Up Queue`;
  const tooltip = `${label} (${catchUpShortcut})`;
  const approvalsLabel = gt`Approval Queue (${{ count: pendingApprovalCount }} waiting)`;
  const approvalsTooltip = `${approvalsLabel} (${approvalsShortcut})`;

  return (
    <>
      {pendingApprovalCount > 0 ? (
        <SidebarHeaderIconButton
          label={approvalsLabel}
          tooltip={approvalsTooltip}
          data-testid="approval-queue-trigger"
          onClick={() => openCatchUp({ mode: "approvals" })}
        >
          <ShieldQuestionIcon className="text-warning-foreground" />
          <span
            aria-hidden
            className="pointer-events-none absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-warning px-0.5 text-3xs font-semibold leading-none text-warning-foreground tabular-nums"
          >
            {pendingApprovalCount > 99 ? "99+" : pendingApprovalCount}
          </span>
        </SidebarHeaderIconButton>
      ) : null}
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
    </>
  );
}
