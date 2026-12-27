"use client";

import { useId } from "react";

import { toDesignName } from "kzkt/design/format/discover";
import { Cloud, GitBranch, HardDrive, Trash } from "lucide-react";

import { ActionRow } from "@/components/canvas/action-row";
import { BranchName } from "@/components/ui/branch-name";
import { DestructiveDialog } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CURRENT_CHOICE_TEXT } from "@/shared/lib/colours";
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
  /** Changes to the other designs of this copy, which a switch would write over as well. */
  otherChanges: FileChange[];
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
 * still full of its files. `refs.ts` enforces it; this is the same rule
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
 * See `refs.ts` for why this does not refuse an unmerged branch the way `git branch -d` does: the guard
 * is here instead.
 */
export function BranchList({
  branch,
  branches,
  changes,
  otherChanges,
  fallback,
  remote,
  onRemote,
  onSwitch,
  onDelete,
}: BranchListProps) {
  const isDirty = changes.length + otherChanges.length > 0;
  const otherNames = otherChanges.map(({ path }) => toDesignName(path)).join(", ");
  const what = changes.length > 0 ? "your changes" : `your changes to ${otherNames}`;
  const reasonId = useId();
  const isHeldBack = isDirty && branches.length > 1;

  return (
    <div className="flex flex-col gap-1">
      <ul className="flex flex-col gap-0.5">
        {branches.map((each) => {
          const isCurrent = each === branch;
          const handleSwitch = (): void => {
            if (!isCurrent) onSwitch(each);
          };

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
              <Tooltip disabled={!isCurrent}>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      // The branch of the board stays reachable, so that its note opens with the focus.
                      aria-disabled={isCurrent || undefined}
                      disabled={!isCurrent && isDirty}
                      onClick={handleSwitch}
                      aria-describedby={isDirty && !isCurrent ? reasonId : undefined}
                      className={cn(
                        "flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm focus-ring focus-visible:ring-inset disabled:cursor-default aria-disabled:cursor-default",
                        isCurrent
                          ? cn("bg-accent", CURRENT_CHOICE_TEXT)
                          : "text-muted-foreground hover:bg-accent/50 hover:text-foreground disabled:hover:bg-transparent",
                      )}
                    />
                  }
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
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <span
                            aria-label={onRemote.includes(each) ? "on the remote" : "local only"}
                            className="flex shrink-0 items-center text-muted-foreground-subtle"
                          />
                        }
                      >
                        {onRemote.includes(each) ? (
                          <Cloud aria-hidden className="size-3" />
                        ) : (
                          <HardDrive aria-hidden className="size-3" />
                        )}
                      </TooltipTrigger>
                      <TooltipContent variant="note">
                        {onRemote.includes(each)
                          ? `${each} is on ${remote}.`
                          : `${each} is in this browser only. Pushing it puts it on ${remote}.`}
                      </TooltipContent>
                    </Tooltip>
                  )}
                  <span className="truncate">{each}</span>
                </TooltipTrigger>
                <TooltipContent>Already on this branch</TooltipContent>
              </Tooltip>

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
      {isHeldBack && (
        <p id={reasonId} className="text-xs text-muted-foreground">
          Commit {what} to switch to another branch.
        </p>
      )}
    </div>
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
      <ActionRow icon={<Trash className="size-3" />} label={refusal} disabled onClick={undefined} />
    );
  }

  return (
    <DestructiveDialog
      trigger={
        <ActionRow
          icon={<Trash className="size-3" />}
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
          Any commits only <BranchName>{name}</BranchName> has go with it. Commits it shares with
          another branch stay — deleting a branch removes the NAME, and with it the only handle on
          anything nothing else points at.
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
