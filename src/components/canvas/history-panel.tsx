"use client";

import { GitBranch } from "lucide-react";

import { BranchName } from "@/components/ui/branch-name";
import { Button } from "@/components/ui/button";

import { CommitLog } from "./commit-log";
import { useRepositoryBinding } from "./design-provider";
import { hasWorkUnderSwitch } from "./repository-snapshot";

/**
 * What this design's repository holds, and nothing else: the commits, newest first. The controls are on
 * the bar, in `git-controls.tsx`.
 *
 * **The one thing it still answers for is a branch that does not hold this design**, because there is no
 * log to show, and the useful thing to offer is the branches that do have it.
 */
export function HistoryPanel() {
  const repository = useRepositoryBinding();
  if (!repository) return null;

  const { state, branch, designOn } = repository.snapshot;
  const isHeldBack = hasWorkUnderSwitch(repository.snapshot);

  if (state === "absent") {
    return (
      <div className="flex flex-col gap-2 px-3 py-3">
        <p className="text-sm font-semibold">Not on this branch</p>
        <p className="max-w-prose text-sm leading-snug text-muted-foreground">
          <BranchName>{branch}</BranchName> does not hold this design. A repository holds many
          designs, and a branch is a different set of them.
        </p>

        {designOn.length === 0 ? (
          <p className="max-w-prose text-sm leading-snug text-muted-foreground">
            No branch here holds it either — it exists on the remote, and this clone has not fetched
            a branch that has it.
          </p>
        ) : (
          <div className="flex flex-col items-start gap-1">
            <p className="text-sm leading-snug text-muted-foreground">
              {designOn.length === 1 ? "It is on:" : "It is on these branches:"}
            </p>
            {designOn.map((each) => (
              <Button
                key={each}
                variant="outline"
                size="sm"
                disabled={isHeldBack}
                onClick={() => void repository.switchTo(each)}
              >
                <GitBranch aria-hidden data-icon="inline-start" />
                {each}
              </Button>
            ))}
            {isHeldBack && (
              <p className="text-xs leading-snug text-muted-foreground">
                Commit first — moving branches rewrites these files, the way{" "}
                <span className="font-mono">git checkout</span> does.
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  return <CommitLog />;
}
