"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toBranchName } from "@/git-provider/commit-message";

import type { ChangeEvent, KeyboardEvent, ReactElement } from "react";

/**
 * Naming a branch, with the derived name already in the field.
 *
 * **The name was never asked for, and that was right for one reason and wrong
 * for another.** Deriving it from the commit subject means the words somebody
 * has already typed become the branch, which beats a prompt asking for the same
 * words in a different box. But it is a GUESS, and a guess with no way to
 * correct it is a control that names your work for you — the first branch
 * anybody made here came out `update-design`, because that is what an untouched
 * draft says.
 *
 * So the guess stays and becomes a starting value. Open, Return, and it behaves
 * exactly as the button did; type first and it does not.
 *
 * **Where it starts from is a choice too, and the two choices interact.** From
 * the current branch, uncommitted work comes along — `git branch` only moves
 * HEAD, and the files on disk are untouched. From anywhere else the files have
 * to be rewritten, which is a checkout and needs a clean tree. The dialog says
 * which of those is about to happen rather than making somebody learn it, and
 * the other branches are simply unavailable while the tree is dirty.
 *
 * **Free text, normalised on submit rather than refused.** git rejects spaces,
 * `..`, `~`, `^`, `:` and a trailing `.lock`, and `toBranchName` already exists
 * to turn a sentence into something git takes — its own note says refusing on
 * git's behalf teaches nobody anything. What this adds is that the rewrite is
 * SHOWN before it happens, because silently renaming what somebody typed is the
 * other way to be unhelpful.
 */

interface BranchDialogProps {
  /**
   * What opens it. `DialogTrigger` RENDERS this element rather than wrapping
   * it, so it has to be a single element.
   */
  trigger: ReactElement;
  /** The branch HEAD is on — the default start point, and the only safe one when dirty. */
  current: string;
  /** Every branch, so the start point can be one this working copy is not on. */
  branches: string[];
  /** Uncommitted files. Any at all fixes the start point to `current`. */
  isDirty: boolean;
  /** The name derived from the draft commit subject — what the field opens with. */
  suggested: string;
  onStart: (name: string, from: string) => void;
}

export function BranchDialog({
  trigger,
  current,
  branches,
  isDirty,
  suggested,
  onStart,
}: BranchDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState(suggested);
  const [from, setFrom] = useState(current);

  /*
   * Reseeded on every open, not once.
   *
   * `useState(suggested)` alone keeps the first draft's name forever — the
   * subject moves as somebody edits the design, and a field that opens with a
   * stale guess is worse than one that opens empty.
   */
  const onOpenChange = (open: boolean) => {
    if (open) {
      setTyped(suggested);
      setFrom(current);
    }
    setIsOpen(open);
  };

  const name = toBranchName(typed);

  const onSubmit = () => {
    setIsOpen(false);
    onStart(name, from);
  };

  const onFromChange = (event: ChangeEvent<HTMLSelectElement>) => {
    setFrom(event.target.value);
  };

  /** Return submits, so the suggested name is one keystroke away. */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") onSubmit();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create branch</DialogTitle>
          <DialogDescription>
            {from === current
              ? "Uncommitted work comes with it, which is what a branch is for."
              : "Starting somewhere else rewrites the files on disk, the way git checkout does."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 py-2">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">Name</span>
            <Input
              autoFocus
              value={typed}
              placeholder="scale-up"
              className="font-mono"
              onChange={(event) => {
                setTyped(event.target.value);
              }}
              onKeyDown={onKeyDown}
            />
            {/* Only when it differs, so the ordinary case says nothing. */}
            {name !== typed && (
              <span className="text-sm text-muted-foreground-subtle">
                git will take this as <span className="font-mono">{name}</span>.
              </span>
            )}
          </label>

          {/*
            Always the same control, disabled when it has nothing to offer.

            Gating the row on `branches.length > 1` made it vanish on a
            repository with one branch, which reads as a missing feature rather
            than an absent choice — and swapping it for plain text made the
            dialog a different shape in the common case. A disabled select is
            the same row either way and still says where the branch starts,
            which is worth stating even when there is one answer.

            Dirty disables it too, for a different reason: a dirty tree does not
            make the other branches a worse choice, it makes them an impossible
            one — starting elsewhere is a checkout, and a checkout rewrites the
            files.
          */}
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">From</span>
            <select
              value={from}
              disabled={branches.length <= 1 || isDirty}
              onChange={onFromChange}
              className="focus-ring h-9 rounded-lg border border-input bg-transparent px-3 font-mono text-base disabled:cursor-not-allowed disabled:opacity-70 md:text-sm"
            >
              {branches.map((each) => (
                <option key={each} value={each}>
                  {each}
                  {each === current ? " (here)" : ""}
                </option>
              ))}
            </select>
            {branches.length > 1 && isDirty && (
              <span className="text-sm text-muted-foreground-subtle">
                Commit first to start from another branch — a checkout would overwrite these files.
              </span>
            )}
          </label>
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button onClick={onSubmit}>Create branch</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
