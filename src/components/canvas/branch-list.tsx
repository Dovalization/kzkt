"use client";

import { Cloud, GitBranch, HardDrive, Trash2 } from "lucide-react";

import { ActionRow } from "@/components/canvas/action-row";
import { DestructiveDialog } from "@/components/ui/dialog";
import { cn } from "@/shared/utils/cn";

import type { FileChange } from "@/workspace/status";

interface BranchListProps {
  branch: string;
  branches: string[];
  /** The repository's default branch — the one an address with no query means. */
  fallback: string;
  /** The host a delete also reaches, when there is one. */
  remote: string | undefined;
  /** The branches the remote has. Anything absent from it is local-only. */
  onRemote: string[];
  changes: FileChange[];
  onSwitch: (name: string) => void;
  onDelete: (name: string) => void;
}

interface DeleteBranchProps {
  name: string;
  onDelete: (name: string) => void;
  /** Where it also goes, when there is one. `undefined` means this browser only. */
  remote: string | undefined;
  /** What stops it, shown on the disabled control. `undefined` means it may go. */
  refusal: string | undefined;
}

/**
 * Why this branch cannot be deleted, or `undefined` if it can.
 *
 * **The current branch** is git's own refusal and for git's reason: deleting
 * the ref HEAD points at leaves a repository with no branch and a working tree
 * still full of its files. `branches.ts` enforces it; this is the same rule
 * said before the click.
 *
 * **The default branch** is this app's, and it closes a break rather than
 * expressing taste: omitting `?branch=` resolves to `main`, so a repository
 * without one has a default address that opens nothing. Deleting it was
 * allowed from any other branch until this existed.
 */
const whyNotDelete = (name: string, current: string, fallback: string): string | undefined => {
  if (name === current) return "Switch to another branch to delete this one";
  if (name === fallback) return `Cannot delete ${name} — it is the default branch`;
  return undefined;
};
/**
 * Every branch, with the two things you can do to one that is not this one.
 *
 * **Switching and deleting share a list because they share a question** — which
 * branch — and asking it twice, once in a picker and once in a confirm, is the
 * step that makes a delete feel like a form. Here the row IS the answer.
 *
 * **The confirm is a `DestructiveDialog`, and the objection to it was wrong.**
 * Two presses in the row shipped first, on the argument that a dialog launched
 * from a popover would be dismissed by the press that opened it. `PublishDialog`
 * had been doing exactly that from this same panel the whole time: the popover
 * closes and the dialog stays, which is the correct outcome rather than the
 * failure predicted. What the row-confirm actually was is a weaker guard —
 * unlabelled, one pointer-width from the trash it replaces, and gone in a
 * moment — for an action that can destroy commits nothing else has.
 *
 * **And it takes a `confirmPhrase`**, which the first version argued against on
 * the grounds that a branch is usually recoverable. It is not, here. A design's
 * branches live in ONE browser until somebody pushes them, so a local branch's
 * commits routinely exist nowhere else — which is the "nothing to come back to"
 * test the prop documents, met exactly. The name has to be typed, and it is the
 * name rather than a fixed word for the reason `dialog.tsx` gives: `DELETE`
 * becomes muscle memory, and a branch name cannot be typed without looking at
 * which row you are on.
 *
 * See `branches.ts` for why this does not refuse an unmerged branch the way
 * `git branch -d` does — the guard is here instead.
 */
export function BranchList({
  branch,
  branches,
  changes,
  fallback,
  remote,
  onRemote,
  onSwitch,
  onDelete,
}: BranchListProps) {
  const isDirty = changes.length > 0;

  return (
    <ul className="flex flex-col border-t border-border pt-1">
      {branches.map((each) => {
        const isCurrent = each === branch;

        return (
          <li key={each} className="flex items-center gap-1">
            {/*
              The selected branch is painted, not ticked.

              A check in a reserved column cost every row the width of an icon
              to mark one of them, and the mark was the smallest thing on the
              line. Colour reads at a glance and needs no column — and it says
              "you are here" the way a selected row does everywhere else, so
              nothing has to be learned.
            */}
            <button
              type="button"
              disabled={isCurrent || isDirty}
              onClick={() => {
                onSwitch(each);
              }}
              title={
                isCurrent
                  ? "Already on this branch"
                  : isDirty
                    ? "Commit first — moving branches rewrites these files, the way git checkout does."
                    : `Switch to ${each}`
              }
              className={cn(
                "focus-ring flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm px-1.5 py-1 font-mono text-2xs focus-visible:ring-inset disabled:cursor-default",
                isCurrent
                  ? "bg-accent text-foreground disabled:hover:bg-accent"
                  : "text-muted-foreground hover:bg-accent/40 hover:text-foreground disabled:hover:bg-transparent",
              )}
            >
              {/*
                Where the branch lives, as a mark rather than a word, and
                BEFORE the name.

                Trailing, it sat at the end of a truncating name, so its
                position moved with every row and it read as punctuation on the
                name rather than a fact about it. Leading, the marks line up in
                a column of their own and the eye reads down them.

                **Both states get one, not just the local ones.** An absent mark
                reads as "not loaded yet" as easily as "on the remote", and the
                column costs the same either way. The disc is the header's own
                `Local only` glyph so it means one thing in both places; the
                cloud is the one Publish and the sync use.

                Absent entirely for a repository with no remote — there every
                branch is local, and a column repeating it says nothing the
                header has not.
              */}
              {remote !== undefined && (
                <span
                  title={
                    onRemote.includes(each)
                      ? `${each} is on ${remote}.`
                      : `${each} is in this browser only. Pushing it puts it on ${remote}.`
                  }
                  aria-label={onRemote.includes(each) ? "on the remote" : "local only"}
                  className="flex shrink-0 items-center text-muted-foreground-subtle"
                >
                  {onRemote.includes(each) ? (
                    <Cloud aria-hidden className="size-3" />
                  ) : (
                    <HardDrive aria-hidden className="size-3" />
                  )}
                </span>
              )}
              <span className="truncate">{each}</span>
            </button>

            {/*
              Every row keeps its trash, and two of them cannot use it.
              Dropping the control left ragged rows and answered nothing; the
              reason travels as the label instead.
            */}
            <DeleteBranch
              name={each}
              onDelete={onDelete}
              remote={onRemote.includes(each) ? remote : undefined}
              refusal={whyNotDelete(each, branch, fallback)}
            />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The guard on a branch, which is the same one every irreversible row here has.
 *
 * Named rather than inlined because `DestructiveDialog` takes eight props and
 * a row that carries them inline stops being readable as a row.
 */
function DeleteBranch({ name, onDelete, refusal, remote }: DeleteBranchProps) {
  const onConfirm = () => {
    onDelete(name);
  };

  if (refusal !== undefined) {
    return (
      <ActionRow
        icon={<Trash2 className="size-3" />}
        label={refusal}
        disabled
        onClick={undefined}
      />
    );
  }

  return (
    <DestructiveDialog
      trigger={
        <ActionRow
          icon={<Trash2 className="size-3" />}
          label={`Delete ${name}`}
          tone="destructive"
        />
      }
      title="Delete this branch?"
      subject={{ icon: <GitBranch aria-hidden className="size-4" />, name }}
      {...(remote === undefined
        ? {}
        : { warning: `This deletes ${name} on ${remote} too, not just in this browser.` })}
      consequences={
        <>
          Any commits only <span className="font-mono">{name}</span> has go with it. Commits it
          shares with another branch stay — deleting a branch removes the NAME, and with it the only
          handle on anything nothing else points at.
          {remote === undefined && (
            <>
              {" "}
              This branch is in this browser only, so there is nowhere else to remove it from and
              nowhere to get it back.
            </>
          )}
        </>
      }
      confirmPhrase={name}
      confirmLabel="Delete branch"
      pendingLabel="Deleting…"
      onConfirm={onConfirm}
    />
  );
}
