import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { BellIcon } from "lucide-react";

import { SidebarHeaderIconButton } from "~/components/sidebar/SidebarThreadHeader";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn, isMacPlatform } from "~/lib/utils";
import { environmentThreadShells } from "~/state/threads";
import { useUiStateStore } from "~/uiStateStore";
import { pendingApprovalThreadCountAtom } from "./approvalQueueAtoms";
import { deriveCatchUpQueue, parseMinuteTickMs } from "./catchUpQueue.logic";
import { useCatchUpStore } from "./catchUpStore";

export function CatchUpButton() {
  const gt = useGT();
  const open = useCatchUpStore((state) => state.open);
  const openCatchUp = useCatchUpStore((state) => state.openCatchUp);
  const closeCatchUp = useCatchUpStore((state) => state.closeCatchUp);
  const dismissedByThreadKey = useCatchUpStore((state) => state.dismissedByThreadKey);
  const threads = useAtomValue(environmentThreadShells.navigationThreadShellsAtom);
  const pendingApprovalCount = useAtomValue(pendingApprovalThreadCountAtom);
  const localVisitedAtByKey = useUiStateStore((state) => state.threadLastVisitedAtById);
  const nowMinute = useNowMinute();
  const nowMs = parseMinuteTickMs(nowMinute);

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
  const unreadCount = summary.unreadCount;
  const hasApprovals = pendingApprovalCount > 0;
  const hasUnread = unreadCount > 0;

  const label = hasApprovals
    ? gt`Catch-Up Queue (${{ count: pendingApprovalCount }} waiting for approval)`
    : hasUnread
      ? gt`Catch-Up Queue (${{ count: unreadCount }} unread)`
      : gt`Catch-Up Queue`;

  const tooltip = (
    <span className="flex flex-col gap-0.5">
      <span>{gt`Catch-Up Queue (${{ shortcut: catchUpShortcut }})`}</span>
      {hasApprovals ? (
        <span className="text-warning-foreground">
          {gt`${{ count: pendingApprovalCount }} waiting for approval (${{ shortcut: approvalsShortcut }})`}
        </span>
      ) : null}
      {hasUnread ? (
        <span className="text-muted-foreground">{gt`${{ count: unreadCount }} unread`}</span>
      ) : null}
    </span>
  );

  return (
    <SidebarHeaderIconButton
      label={label}
      tooltip={tooltip}
      aria-pressed={open}
      data-active={open ? "true" : undefined}
      data-testid="catch-up-queue-trigger"
      onClick={() => {
        if (open) {
          closeCatchUp();
          return;
        }
        openCatchUp(hasApprovals ? { mode: "approvals" } : undefined);
      }}
    >
      <BellIcon className={cn(hasApprovals && "text-warning-foreground")} />
      {hasApprovals || hasUnread ? (
        <span
          aria-hidden
          data-testid={hasApprovals ? "catch-up-approval-dot" : "catch-up-unread-dot"}
          className={cn(
            "pointer-events-none absolute top-1 right-1 size-1.5 rounded-full ring-2 ring-sidebar",
            hasApprovals ? "bg-warning" : "bg-primary",
          )}
        />
      ) : null}
    </SidebarHeaderIconButton>
  );
}
