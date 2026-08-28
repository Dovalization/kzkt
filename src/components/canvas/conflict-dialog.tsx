"use client";

import { useState } from "react";

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { compareSolves } from "kzkt/simulation/solve-diff";
import { solve } from "kzkt/simulation/solver";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { isVisibleChange, signedFixed } from "@/shared/lib/format";

import { useRepositoryBinding } from "./design-provider";
import { Reading } from "./inspector/reading";
import { components } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";

import type { SolveInput } from "kzkt/simulation/output";

/**
 * Two designs with no shared commit, as two designs you can read.
 *
 * **There is no merge here.** Phase 39 said "and there cannot be", because the
 * working copy's history was snapshots and a push replayed commits under new
 * shas — so the two lines shared no commit BY CONSTRUCTION. Phase 39.5 made the
 * working copy a clone, so a merge base exists now and this dialog kept its
 * shape anyway: two complete designs is a better answer than conflict markers
 * in a file nobody edits by hand, and it is a comparison this app is unusually
 * well equipped to make. `docs/MILESTONE-39.md`, `docs/MILESTONE-39.5.md`
 *
 * **Two situations reach it.** A branch that moved under uncommitted work, and a
 * pre-39.5 working copy whose synthetic history had to be replaced. Identical
 * state, different sentence — see `reason` below.
 *
 * **A dialog rather than a second board**, and that is not a compromise:
 * `solve()` is pure and cheap, so running their version is a CALL, not a
 * canvas. The figures are the run. `fix-preview.tsx` established the shape —
 * solve two designs, show `compareSolves`, act from the footer — and this is
 * the same question with a different source for the second design.
 *
 * **It opens only on divergence.** All three of its actions assume something to
 * reconcile; opened deliberately on a branch that agrees with its remote, every
 * one of them is greyed and the dialog is a mode that does nothing.
 */

/**
 * Their design, solved at the workload this board is running.
 *
 * **Their workload when their file carries one, this board's otherwise.** The
 * workload is a pinned INPUT to `solve` rather than part of the design
 * (invariant 4) — so a file with no workload block has not "changed" it, and
 * comparing against a different one would attribute the traffic to the design.
 *
 * `undefined` for a file that will not parse, which is a real answer: the
 * remote holds something this version cannot read, and no comparison is
 * possible. Keeping yours is then the only answer that loses nothing.
 */
const solveTheirs = (text: string, input: SolveInput) => {
  try {
    const parsed = parseDesignText(text);
    const workload = toWorkload(parsed.document);
    return solve(
      {
        ...input,
        design: fromDesignDocument(parsed.document),
        ...(workload === undefined ? {} : { workload }),
      },
      { components },
    );
  } catch {
    return undefined;
  }
};

export function ConflictDialog() {
  const repository = useRepositoryBinding();
  const input = useSolveInput();
  const solution = useSolution();
  const [isWorking, setIsWorking] = useState(false);

  const diverged = repository?.snapshot.diverged;

  const onTakeTheirs = () => {
    setIsWorking(true);
    void repository
      ?.takeTheirs()
      .then((taken) => {
        toast.add(
          taken
            ? { title: "Took the repository's version" }
            : {
                title: "Commit first",
                description: "This overwrites the files here.",
                type: "error",
              },
        );
      })
      .finally(() => {
        setIsWorking(false);
      });
  };

  const onKeepMine = () => {
    setIsWorking(true);
    void repository
      ?.keepMine()
      .then((name) => {
        toast.add(
          name === undefined
            ? { title: "Could not keep this version", type: "error" }
            : { title: `Kept on ${name}`, description: "Pushed, so it exists somewhere else too." },
        );
      })
      .finally(() => {
        setIsWorking(false);
      });
  };

  const onReplay = () => {
    setIsWorking(true);
    void repository
      ?.replayOntoTheirs()
      .then((outcome) => {
        if (!outcome) {
          toast.add({ title: "Could not replay onto their version", type: "error" });
          return;
        }

        // The dropped ones are the point. An edit that silently did not apply
        // is the destructive failure `rebasedPatch`'s own comment names.
        toast.add({
          title: `Replayed ${outcome.replayed.length.toString()} of ${(outcome.replayed.length + outcome.dropped.length).toString()}`,
          ...(outcome.dropped.length === 0
            ? {}
            : {
                description: `Could not apply: ${outcome.dropped.join(", ")}.`,
                type: "error" as const,
              }),
        });
      })
      .finally(() => {
        setIsWorking(false);
      });
  };

  if (!repository || diverged === undefined) return null;

  const { branch, changes } = repository.snapshot;
  const theirs = solveTheirs(diverged.text, input);
  const difference = theirs ? compareSolves(solution, theirs) : undefined;

  /*
   * The one sentence the tool is allowed to say, and only when the computation
   * settles it: nothing dropped AND no behavioural difference. Everything else
   * gets the figures and no advice — a claim derived from a computation is
   * defensible, one derived from a resemblance is not, and the difference is
   * invisible in the UI. `docs/MILESTONE-39.md`
   */
  const isIdentical =
    difference !== undefined &&
    difference.affected.length === 0 &&
    difference.appeared.length === 0 &&
    difference.disappeared.length === 0 &&
    !isVisibleChange(difference.p99Ms) &&
    !isVisibleChange(difference.errorRate * 100, 1);

  const isDirty = changes.length > 0;

  /*
   * **Replay is not always on offer, so the copy cannot always promise it.**
   * `rebase` replays the store's PENDING history, and nothing advances
   * `persistedThrough` on the git path — so after a reload that history is
   * empty, replaying nothing onto theirs IS take-theirs, and the button is
   * hidden. This is what stops the sentence above it offering a third choice
   * that is not there.
   *
   * Found by running a migration rather than by reading one: arriving at a
   * migration MEANS a reload, so the hidden-button case is the common one there
   * rather than the edge.
   */
  const canReplay = repository.hasReplayable();
  const choices = canReplay ? "pick one, or replay yours onto theirs" : "pick one";

  return (
    <Dialog open>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          {/*
            **Two sentences for one state, which is what `reason` is for.** The
            situation is identical either way — two designs, no shared commit —
            and "the branch moved under your work" is simply false of a
            migration: the branch did not move, the substrate under it did.
            Inferring which from the state would be one state meaning two
            things, so `repository-binding.ts` says which. `docs/MILESTONE-38.md`
            records where that lesson came from.
          */}
          <DialogTitle>
            {diverged.reason === "migrated" ? (
              <>This design&rsquo;s history was rebuilt</>
            ) : (
              <>
                <span className="font-mono">{branch}</span> moved under your work
              </>
            )}
          </DialogTitle>
          <DialogDescription>
            {diverged.reason === "migrated" ? (
              <>
                This browser held <span className="font-mono">{branch}</span> as a snapshot rather
                than a clone, so its history shared no commit with the repository and had to be
                replaced. The repository is at{" "}
                <span className="font-mono">{diverged.sha.slice(0, 7)}</span>, and the work you had
                not committed is still here — {choices}.
              </>
            ) : (
              <>
                It is at <span className="font-mono">{diverged.sha.slice(0, 7)}</span> on the
                repository, and this copy has changes of its own. There is no common commit to merge
                from, so these are two whole designs — {choices}.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {difference === undefined ? (
          <p className="text-sm text-muted-foreground">
            The repository&rsquo;s version could not be read as a design, so it cannot be compared.
            Keeping yours is the only answer that loses nothing.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            <p className="text-sm text-muted-foreground">Theirs, against what is on the board:</p>
            <Reading
              label="p99"
              value={signedFixed(difference.p99Ms, " ms")}
              isWorse={difference.p99Ms > 0 && isVisibleChange(difference.p99Ms)}
            />
            <Reading
              label="errors"
              value={signedFixed(difference.errorRate * 100, "%", 1)}
              isWorse={difference.errorRate > 0 && isVisibleChange(difference.errorRate * 100, 1)}
            />
            {difference.affected.length +
              difference.appeared.length +
              difference.disappeared.length >
              0 && (
              <p className="text-sm text-muted-foreground">
                {difference.affected.length === 1
                  ? "1 node behaves differently"
                  : `${difference.affected.length.toString()} nodes behave differently`}
                {difference.appeared.length + difference.disappeared.length > 0 &&
                  `, ${difference.appeared.length.toString()} are only in theirs and ${difference.disappeared.length.toString()} only in yours`}
                .
              </p>
            )}
            {isIdentical && (
              <p className="text-sm text-muted-foreground">
                The two solve identically at this traffic. Taking theirs changes nothing you can
                measure here.
              </p>
            )}
          </div>
        )}

        {isDirty && (
          <p className="text-sm text-muted-foreground-subtle">
            Commit your changes to take theirs — that overwrites these files, the way{" "}
            <span className="font-mono">git checkout</span> does. Keeping yours works either way.
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" disabled={isWorking || isDirty} onClick={onTakeTheirs}>
            Take theirs
          </Button>
          {canReplay && (
            <Button variant="outline" disabled={isWorking || isDirty} onClick={onReplay}>
              Replay mine onto theirs
            </Button>
          )}
          <Button disabled={isWorking} onClick={onKeepMine}>
            Keep mine
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
