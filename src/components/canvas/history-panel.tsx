"use client";

import { GitBranch } from "lucide-react";

import { Button } from "@/components/ui/button";

import { CommitLog } from "./commit-log";
import { useRepositoryBinding } from "./design-provider";

/**
 * What this design's repository holds, and nothing else.
 *
 * **The panel is the log; the bar is the flow.** Phase 38.5 arrived at that in
 * three moves, and the middle one was wrong. The gate asked for two tabs split
 * on committed versus uncommitted; building it raised the question of what
 * separates them, and `git status` from `git log` turned out to be a division
 * inside one subject — so they merged. Then the merged panel still carried a
 * row of controls above the log, which put the branch a second time forty
 * pixels from where the status bar already said it, and charged a design with
 * nothing uncommitted for controls it could not use.
 *
 * So the controls went to the bar — `git-controls.tsx` — and this is what is
 * left: the commits, newest first. `docs/MILESTONE-38.5.md`
 *
 * **The one thing it still answers for is a branch that does not hold this
 * design**, because that is not a fact about the log — there is no log to show,
 * and the useful thing to offer is the branches that do have it.
 */
export function HistoryPanel() {
  const repository = useRepositoryBinding();
  if (!repository) return null;

  const { state, branch, designOn, changes } = repository.snapshot;

  /*
   * A design that is not on this branch gets the offer instead of the log.
   *
   * There is nothing to show — the file is not there — and `switchTo` already
   * exists, which is what lets this be a control rather than a sentence saying
   * where to go. `docs/MILESTONE-37.md`
   */
  if (state === "absent") {
    return (
      <div className="flex flex-col gap-2 px-3 py-3">
        <p className="text-sm font-medium">Not on this branch</p>
        <p className="max-w-prose text-sm leading-snug text-muted-foreground">
          <span className="font-mono">{branch}</span> does not hold this design. A repository holds
          many designs, and a branch is a different set of them.
        </p>

        {designOn.length === 0 ? (
          <p className="max-w-prose text-sm leading-snug text-muted-foreground">
            No branch here holds it either — it exists on the remote, and this copy has not fetched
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
                disabled={changes.length > 0}
                onClick={() => void repository.switchTo(each)}
              >
                <GitBranch aria-hidden data-icon="inline-start" />
                <span className="font-mono">{each}</span>
              </Button>
            ))}
            {changes.length > 0 && (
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
