import { part, plural, useGT } from "gt-react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

export function CatchUpHiddenScopeEmptyAction({
  hiddenCount,
  kind,
  onShowAllProjects,
}: {
  hiddenCount: number;
  kind: "items" | "approvals";
  onShowAllProjects: () => void;
}) {
  const gt = useGT();
  return (
    <Button size="xs" variant="outline" onClick={onShowAllProjects}>
      {kind === "approvals"
        ? gt`${plural(
            { count: hiddenCount },
            {
              one: part`${{ count: hiddenCount }} approval in other projects · Show all`,
              other: part`${{ count: hiddenCount }} approvals in other projects · Show all`,
            },
          )}`
        : gt`${plural(
            { count: hiddenCount },
            {
              one: part`${{ count: hiddenCount }} item in other projects · Show all`,
              other: part`${{ count: hiddenCount }} items in other projects · Show all`,
            },
          )}`}
    </Button>
  );
}

export function CatchUpHiddenScopeBar({
  hiddenCount,
  kind,
  compact,
  onShowAllProjects,
  testId,
}: {
  hiddenCount: number;
  kind: "items" | "approvals";
  compact: boolean;
  onShowAllProjects: () => void;
  testId: string;
}) {
  const gt = useGT();
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex items-center justify-between gap-2 border-t border-border/60 bg-muted/20 py-1.5 text-2xs text-muted-foreground",
        compact ? "px-3" : "px-4",
      )}
    >
      <span>
        {kind === "approvals"
          ? gt`${plural(
              { count: hiddenCount },
              {
                one: part`${{ count: hiddenCount }} approval in other projects`,
                other: part`${{ count: hiddenCount }} approvals in other projects`,
              },
            )}`
          : gt`${plural(
              { count: hiddenCount },
              {
                one: part`${{ count: hiddenCount }} item in other projects`,
                other: part`${{ count: hiddenCount }} items in other projects`,
              },
            )}`}
      </span>
      <Button size="micro" variant="ghost-muted" onClick={onShowAllProjects}>
        {gt`Show all`}
      </Button>
    </div>
  );
}
