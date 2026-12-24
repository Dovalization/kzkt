"use client";

import { useState } from "react";

import { isDisjoint } from "kzkt/design/changeset";
import { diffDesigns } from "kzkt/design/diff";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { compareSolves } from "kzkt/simulation/solve-diff";
import { solve } from "kzkt/simulation/solver";
import { GitBranch, GitPullRequestClosed } from "lucide-react";

import { TextWithArrows } from "@/components/ui/arrow-to";
import { BranchName } from "@/components/ui/branch-name";
import { Button } from "@/components/ui/button";
import { CommitId } from "@/components/ui/commit-id";
import {
  DestructiveDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast, toNamedMessage } from "@/components/ui/toast";
import { type FailureTitle, showFailure } from "@/components/workspace/show-failure";
import { describeBesideChanges, mergeBeside } from "@/design/merge-beside";
import { isVisibleChange, plural, signedFixed } from "@/shared/lib/format";

import { CommitForm } from "./commit-form";
import { describeChanges } from "./describe-changes";
import { parseDesignFile } from "./design-file";
import { useRepositoryBinding } from "./design-provider";
import { COMMIT_ACTION } from "./git-panel-request";
import { Reading } from "./inspector/reading";
import { components } from "./registry";
import { readRepositoryError } from "./repository-origin";
import { useSolution, useSolveInput } from "./solution-provider";

import type { DesignFileContent } from "@/design/merge-beside";
import type { SolveInput } from "kzkt/simulation/output";

/**
 * Two designs with no shared commit, as two designs you can read.
 *
 * **There is a merge base and still no text merge.** Two complete designs are a better answer than
 * conflict markers in a file nobody edits by hand, and markers would stop it parsing at all.
 *
 * **Two situations reach it.** A branch that moved under uncommitted work, and a pre-39.5 working copy
 * whose synthetic history had to be replaced. Identical state, different sentence: see `reason` below.
 *
 * **It opens only on divergence.** All three of its actions assume something to reconcile.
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
      workload,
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

/** What one side did since the base: its traffic first, because every figure depends on it. */
const describeSide = (base: DesignFileContent, side: DesignFileContent): string[] => {
  const requestClasses = (side.workload ?? base.workload)?.requestClasses ?? [];
  return [
    ...describeBesideChanges(base, side),
    ...describeChanges(
      diffDesigns(base.design, side.design),
      base.design,
      side.design,
      components,
      requestClasses,
    ),
  ];
};

const formatList = (names: readonly string[]): string =>
  new Intl.ListFormat(undefined, { style: "long", type: "conjunction" }).format(names);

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
  /** Other designs that both sides changed, whose changes from here are on `kept` too. */
  const [otherDesigns, setOtherDesigns] = useState<readonly string[]>([]);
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

  const showNotDone = (title: FailureTitle, thrown: unknown) => {
    if (!repository) return;
    showFailure({
      title,
      ...readRepositoryError(thrown, repository),
      steps: { commit: COMMIT_ACTION },
    });
  };

  const onTakeTheirs = () => {
    setIsWorking(true);
    void repository
      ?.takeTheirs()
      .then((taken) => {
        setKept(taken.kept);
        setOtherDesigns(taken.otherDesigns);
        if (taken.kept === undefined)
          toast.add({ title: "Took the repository's version", type: "success" });
      })
      .catch((error: unknown) => {
        showNotDone("Could not take the repository's version", error);
      })
      .finally(() => {
        setIsWorking(false);
      });
  };

  const onPushKept = (name: string) => {
    setIsWorking(true);
    void repository
      ?.sendBranch(name)
      .then(() => {
        toast.add({
          ...toNamedMessage({
            action: "Pushed",
            name,
            thing: "the branch",
            sentence: "Your commit exists somewhere else too.",
          }),
          type: "success",
        });
        setKept(undefined);
      })
      .catch((error: unknown) => {
        showNotDone({ action: "Could not push", name, thing: "the branch" }, error);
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
      .then(() => {
        toast.add({
          ...toNamedMessage({
            action: "Deleted",
            name,
            thing: "the branch",
            sentence: "The commit only it had is gone with it.",
          }),
          type: "success",
        });
        setKept(undefined);
      })
      .catch((error: unknown) => {
        showNotDone({ action: "Could not delete", name, thing: "the branch" }, error);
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
        toast.add({
          ...toNamedMessage({
            action: "Kept your version on",
            name,
            thing: "a branch",
            sentence: "In this browser only, until you push it.",
          }),
          type: "success",
        });
      })
      .catch((error: unknown) => {
        showNotDone("Could not keep your version", error);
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
        setKept(outcome.kept);
        setOtherDesigns(outcome.otherDesigns);
        // The dropped ones are the point. An edit that silently did not apply
        // is the destructive failure `rebasedPatch`'s own comment names.
        toast.add({
          title: `Replayed ${outcome.replayed.length.toString()} of ${plural(outcome.replayed.length + outcome.dropped.length, "edit", "edits")}`,
          ...(outcome.dropped.length === 0
            ? { type: "success" as const }
            : {
                description: `Not applied: ${outcome.dropped.join(", ")}.`,
                type: "warning" as const,
              }),
        });
      })
      .catch((error: unknown) => {
        showNotDone("Could not replay your edits", error);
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
          <DialogHeader icon={<GitBranch aria-hidden />} tone="warning">
            <DialogTitle>Your commit is on {kept}</DialogTitle>
          </DialogHeader>
          <DialogDescription>
            <BranchName>{repository.snapshot.branch}</BranchName>
            {/* Explicit, because the description dropped the space a line break left here. */}
            {" is now the repository’s version. Your commit stays on that branch, in this "}
            browser, until you push it or delete it.
            {otherDesigns.length > 0 &&
              ` It has your changes to ${formatList(otherDesigns)} too, which both sides changed.`}
          </DialogDescription>
          <DialogFooter>
            <Button
              variant="outline"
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
                  The commit only <BranchName>{kept}</BranchName> has goes with it. This branch is
                  in this browser only, so there is nowhere else to remove it from and nowhere to
                  get it back.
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
  const base = parseDesignFile(diverged.base?.text);
  const attribution =
    base === undefined || theirs === undefined
      ? undefined
      : {
          mine: summarise(describeSide(base, input)),
          theirs: summarise(describeSide(base, theirs)),
        };

  const isIndependent =
    base !== undefined &&
    theirs !== undefined &&
    isDisjoint(base.design, input.design, theirs.design) &&
    mergeBeside(base, input, theirs).dropped.length === 0;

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

  const origin =
    diverged.base === undefined ? (
      <>There is no common commit to merge from, so these are two whole designs.</>
    ) : (
      <>
        Both started from <CommitId>{diverged.base.sha.slice(0, 7)}</CommitId>.
      </>
    );

  const mineText = attribution?.mine || "changed nothing";
  const theirsText = attribution?.theirs || "changed nothing";

  return (
    <Dialog open onOpenChange={onDialogChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader icon={<GitPullRequestClosed aria-hidden />} tone="warning">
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
              <>Conflict on {branch}</>
            )}
          </DialogTitle>
        </DialogHeader>
        <DialogDescription>
          {diverged.reason === "migrated" ? (
            <>
              This browser held <BranchName>{branch}</BranchName> as a snapshot rather than a clone,
              so its history shared no commit with the repository and had to be replaced. The
              repository is at <CommitId>{diverged.sha.slice(0, 7)}</CommitId>, and the work you had
              not committed is still here — {choices}.
            </>
          ) : (
            <>
              The repository&rsquo;s <BranchName>{branch}</BranchName> is at{" "}
              <CommitId>{diverged.sha.slice(0, 7)}</CommitId>, and this clone has changes of its
              own. {origin}
            </>
          )}
        </DialogDescription>

        {attribution !== undefined && (
          <div className="flex flex-col gap-1 text-sm">
            <p className="text-muted-foreground">
              <span className="text-foreground">You</span> <TextWithArrows text={mineText} />
            </p>
            <p className="text-muted-foreground">
              <span className="text-foreground">The repository</span>{" "}
              <TextWithArrows text={theirsText} />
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
            <p className="px-3 text-xs text-muted-foreground-subtle">
              Taking theirs or replaying overwrites this file, so commit first. Keeping yours needs
              no commit.
            </p>
            <CommitForm repository={repository} />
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
