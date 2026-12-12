"use client";

import { useState } from "react";

import { isDisjoint } from "kzkt/design/changeset";
import { diffDesigns } from "kzkt/design/diff";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { compareSolves } from "kzkt/simulation/solve-diff";
import { solve } from "kzkt/simulation/solver";
import { GitBranch } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DestructiveDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { isVisibleChange, plural, signedFixed } from "@/shared/lib/format";

import { CommitForm } from "./commit-form";
import { describeChanges } from "./describe-changes";
import { useRepositoryBinding } from "./design-provider";
import { Reading } from "./inspector/reading";
import { components } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";

import type { Design } from "kzkt/design/design";
import type { SolveInput } from "kzkt/simulation/output";

/**
 * Two designs with no shared commit, as two designs you can read.
 *
 * **There is a merge base and still no text merge.** Phase 39 said "and there
 * cannot be", because the working copy's history was snapshots and a push
 * replayed commits under new shas — so the two lines shared no commit BY
 * CONSTRUCTION. Phase 39.5 made the working copy a clone, and this dialog kept
 * its shape: two complete designs is a better answer than conflict markers in a
 * file nobody edits by hand, and markers would stop it parsing at all.
 * Phase 39, Phase 39.5
 *
 * **What the base changed is what the dialog can SAY.** One diff compares two
 * documents and cannot tell you who moved; two diffs from a common ancestor
 * name each side’s own work, and whether those touched different elements is a
 * set intersection rather than a resemblance — which is the line Phase 39 drew
 * between a claim this tool may make and one it may not.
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
 * Their file, read once — the design the comparison needs and the run both.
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
const parseTheirs = (text: string, input: SolveInput) => {
  try {
    const parsed = parseDesignText(text);
    const design = fromDesignDocument(parsed.document);
    const workload = toWorkload(parsed.document);

    return {
      design,
      solution: solve(
        { ...input, design, ...(workload === undefined ? {} : { workload }) },
        { components },
      ),
    };
  } catch {
    return undefined;
  }
};

/**
 * The base, which never needs solving — nobody is choosing it, it is only what
 * the two sides are measured FROM.
 */
const parseBase = (text: string | undefined): Design | undefined => {
  if (text === undefined) return undefined;

  try {
    return fromDesignDocument(parseDesignText(text).document);
  } catch {
    return undefined;
  }
};

/**
 * One side's edits, as a line.
 *
 * Truncated because this sits above the figures rather than instead of them:
 * the exact account of a large change is the design itself, and a paragraph
 * here would push the numbers off the dialog.
 */
const SHOWN_EDITS = 3;

const summarise = (lines: readonly string[]): string => {
  const rest = lines.length - SHOWN_EDITS;
  const shown = lines.slice(0, SHOWN_EDITS).join(", ");

  return rest > 0 ? `${shown}, and ${rest.toString()} more` : shown;
};

export function ConflictDialog() {
  const repository = useRepositoryBinding();
  const input = useSolveInput();
  const solution = useSolution();
  const [isWorking, setIsWorking] = useState(false);
  /*
   * The branch a reset left the local commit on, while the dialog offers to
   * push it or delete it. Set after taking theirs or replaying, cleared by
   * either offer or by closing. `undefined` is the common case: the remote
   * already held every local commit, so nothing needed keeping.
   */
  const [kept, setKept] = useState<string | undefined>(undefined);
  /*
   * The divergence somebody closed the dialog over, by identity: `reconcile`
   * publishes a new object each time it runs, so pressing the sync control
   * reopens the dialog, and a re-render does not. The state is still "behind"
   * on the git button, which is where the way back in is. A65
   */
  const [dismissed, setDismissed] = useState<object | undefined>(undefined);

  const diverged = repository?.snapshot.diverged;

  const onDialogChange = (isOpen: boolean) => {
    if (!isOpen) setDismissed(diverged);
  };

  const onCommittedInDialog = () => {
    toast.add({ title: "Committed", description: "Now choose a version." });
  };

  const onTakeTheirs = () => {
    setIsWorking(true);
    void repository
      ?.takeTheirs()
      .then((taken) => {
        if (taken === undefined) {
          toast.add({
            title: "Commit first",
            description: "This overwrites the files here.",
            type: "error",
          });
          return;
        }
        setKept(taken.kept);
        if (taken.kept === undefined) toast.add({ title: "Took the repository's version" });
      })
      .finally(() => {
        setIsWorking(false);
      });
  };

  const onPushKept = (name: string) => {
    setIsWorking(true);
    void repository
      ?.sendBranch(name)
      .then((sent) => {
        toast.add(
          sent
            ? { title: `Pushed ${name}`, description: "Your commit exists somewhere else too." }
            : { title: `Could not push ${name}`, description: "It stays in this browser." },
        );
        if (sent) setKept(undefined);
      })
      .finally(() => {
        setIsWorking(false);
      });
  };

  /** Closing keeps the branch: it is local, and it stays until pushed or deleted. */
  const onKeptDialogChange = (isOpen: boolean) => {
    if (!isOpen) setKept(undefined);
  };

  const onDeleteKept = (name: string) => {
    setIsWorking(true);
    void repository
      ?.dropBranch(name)
      .then((isGone) => {
        toast.add(
          isGone
            ? { title: `Deleted ${name}`, description: "The commit only it had is gone with it." }
            : { title: `Could not delete ${name}`, type: "error" },
        );
        if (isGone) setKept(undefined);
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
            : { title: `Kept on ${name}`, description: "In this browser only, until you push it." },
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

        setKept(outcome.kept);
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

  if (!repository) return null;

  /*
   * **The commit survived, and this is where somebody hears it.** A toast would
   * time out with the offer in it, and the git panel lists the branch without
   * saying why it exists. Closing keeps the branch: it is local, and it stays
   * until somebody pushes it or deletes it. A67
   */
  if (kept !== undefined) {
    return (
      <Dialog open onOpenChange={onKeptDialogChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Your commit is on <span className="font-mono">{kept}</span>
            </DialogTitle>
            <DialogDescription>
              <span className="font-mono">{repository.snapshot.branch}</span>
              {/* Explicit, because the description dropped the space a line break left here. */}
              {" is now the repository’s version. Your commit stays on that branch, in this "}
              browser, until you push it or delete it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={isWorking}
              onClick={() => {
                onKeptDialogChange(false);
              }}
            >
              Keep it here
            </Button>
            {/*
              The same guard as the branch list's trash, because it is the same
              loss: a commit that exists in one browser and nowhere else.
            */}
            <DestructiveDialog
              trigger={
                <Button variant="outline" disabled={isWorking}>
                  Delete it
                </Button>
              }
              title="Delete this branch?"
              subject={{ icon: <GitBranch aria-hidden className="size-4" />, name: kept }}
              consequences={
                <>
                  The commit only <span className="font-mono">{kept}</span> has goes with it. This
                  branch is in this browser only, so there is nowhere else to remove it from and
                  nowhere to get it back.
                </>
              }
              confirmPhrase={kept}
              confirmLabel="Delete branch"
              pendingLabel="Deleting…"
              onConfirm={() => {
                onDeleteKept(kept);
              }}
            />
            <Button
              disabled={isWorking}
              onClick={() => {
                onPushKept(kept);
              }}
            >
              Push it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  if (diverged === undefined || dismissed === diverged) return null;

  const { branch, changes } = repository.snapshot;
  const theirs = parseTheirs(diverged.text, input);
  const difference = theirs ? compareSolves(solution, theirs.solution) : undefined;

  /*
   * **What each side DID, which needs a common ancestor and nothing else.**
   * `describeChanges` already turns a diff into lines and is what the commit
   * log prints — the same vocabulary in both places, so an edit reads the same
   * way whether it is being reported or being reconciled.
   */
  const base = parseBase(diverged.base?.text);
  const attribution =
    base === undefined || theirs === undefined
      ? undefined
      : {
          mine: summarise(
            describeChanges(diffDesigns(base, input.design), base, input.design, components),
          ),
          theirs: summarise(
            describeChanges(diffDesigns(base, theirs.design), base, theirs.design, components),
          ),
        };

  /*
   * **The second sentence the computation settles**, and the one Phase 39 could
   * not have: whether the two sides touched different elements is an
   * intersection over ids, not a judgement about which edits look independent.
   * It says nothing about which version is better — only that replaying keeps
   * both, which is a fact about the documents. Phase 39
   */
  const isIndependent =
    base !== undefined && theirs !== undefined && isDisjoint(base, input.design, theirs.design);

  /*
   * The one sentence the tool is allowed to say, and only when the computation
   * settles it: nothing dropped AND no behavioural difference. Everything else
   * gets the figures and no advice — a claim derived from a computation is
   * defensible, one derived from a resemblance is not, and the difference is
   * invisible in the UI. Phase 39
   */
  const isIdentical =
    difference !== undefined &&
    difference.affected.length === 0 &&
    difference.appeared.length === 0 &&
    difference.disappeared.length === 0 &&
    !isVisibleChange(difference.p99Ms) &&
    !isVisibleChange(difference.errorRate * 100, 1);

  const isDirty = changes.length > 0;
  // A version this build cannot read is not one to take or replay onto. The
  // sentence about it says so, and the buttons agree with it.
  const cannotTakeTheirs = isWorking || isDirty || theirs === undefined;

  /*
   * **A clause per non-zero count**, which is a copy fix the merge base made
   * visible rather than one it caused: the old sentence led with "0 nodes
   * behave differently" whenever the only thing to report was a node one side
   * had, and then said "1 are only in theirs".
   */
  const nodeClauses =
    difference === undefined
      ? []
      : [
          ...(difference.affected.length === 0
            ? []
            : [
                `${plural(difference.affected.length, "node", "nodes")} behave${
                  difference.affected.length === 1 ? "s" : ""
                } differently`,
              ]),
          ...(difference.appeared.length === 0
            ? []
            : [`${plural(difference.appeared.length, "node", "nodes")} only in theirs`]),
          ...(difference.disappeared.length === 0
            ? []
            : [`${plural(difference.disappeared.length, "node", "nodes")} only in yours`]),
        ];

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

  /*
   * **The sentence has to follow the base, because it is a claim about git.**
   * "There is no common commit" was true of every conflict this dialog could
   * see when it was written, and Phase 39.5 made it false of most of them. A
   * migration is where it is still true, and that branch already exists above.
   */
  const origin =
    diverged.base === undefined ? (
      <>There is no common commit to merge from, so these are two whole designs.</>
    ) : (
      <>
        Both started from <span className="font-mono">{diverged.base.sha.slice(0, 7)}</span>.
      </>
    );

  return (
    <Dialog open onOpenChange={onDialogChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          {/*
            **Two sentences for one state, which is what `reason` is for.** The
            situation is identical either way — two designs, no shared commit —
            and "a conflict on the branch" is simply false of a migration: the
            branch did not move, the substrate under it did.
            Inferring which from the state would be one state meaning two
            things, so `repository-binding.ts` says which. Phase 38
            records where that lesson came from.
          */}
          <DialogTitle>
            {diverged.reason === "migrated" ? (
              <>This design&rsquo;s history was rebuilt</>
            ) : (
              <>
                Conflict on <span className="font-mono">{branch}</span>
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
                The repository&rsquo;s <span className="font-mono">{branch}</span> is at{" "}
                <span className="font-mono">{diverged.sha.slice(0, 7)}</span>, and this clone has
                changes of its own. {origin}
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {attribution !== undefined && (
          <div className="flex flex-col gap-1 text-sm">
            <p className="text-muted-foreground">
              <span className="text-foreground">You</span> {attribution.mine || "changed nothing"}
            </p>
            <p className="text-muted-foreground">
              <span className="text-foreground">The repository</span>{" "}
              {attribution.theirs || "changed nothing"}
            </p>
          </div>
        )}

        {difference === undefined ? (
          <p className="text-sm text-muted-foreground">
            The repository&rsquo;s version could not be read as a design, so it cannot be compared.
            Keeping yours is the only answer that loses nothing.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            <p className="text-sm text-muted-foreground">Taking theirs, at this traffic:</p>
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
            {nodeClauses.length > 0 && (
              <p className="text-sm text-muted-foreground">{nodeClauses.join(", ")}.</p>
            )}
            {isIdentical && (
              <p className="text-sm text-muted-foreground">The two solve the same here.</p>
            )}
            {isIndependent && (
              <p className="text-sm text-muted-foreground">
                You changed different parts of this design, so replaying yours onto theirs keeps
                both.
              </p>
            )}
          </div>
        )}

        {/*
          The commit form, here, because the dialog covers the panel that holds
          it. Taking theirs or replaying overwrites the files, so the uncommitted
          work has to become a commit first — and then the backup branch keeps
          it. Keeping yours works either way. A65
        */}
        {isDirty && (
          <div className="-mx-3 flex flex-col gap-2">
            <p className="px-3 text-sm text-muted-foreground-subtle">
              Taking theirs or replaying overwrites this file, so commit first. Keeping yours needs
              no commit.
            </p>
            <CommitForm repository={repository} onCommitted={onCommittedInDialog} />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" disabled={cannotTakeTheirs} onClick={onTakeTheirs}>
            Take theirs
          </Button>
          {canReplay && (
            <Button variant="outline" disabled={cannotTakeTheirs} onClick={onReplay}>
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
