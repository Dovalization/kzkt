"use client";

import { useState } from "react";

import { GitBranchPlus } from "lucide-react";

import { BranchName } from "@/components/ui/branch-name";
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
 * From another branch than the current one, a checkout needs a clean tree: `git branch` only moves HEAD
 * and leaves the files on disk, but anywhere else the files have to be rewritten.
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
        <DialogHeader icon={<GitBranchPlus aria-hidden />}>
          <DialogTitle>Create branch</DialogTitle>
        </DialogHeader>
        <DialogDescription>
          {from === current
            ? "Uncommitted work comes with it, which is what a branch is for."
            : "Starting somewhere else rewrites the files on disk, the way git checkout does."}
        </DialogDescription>

        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">Name</span>
            <Input
              autoFocus
              value={typed}
              placeholder="scale-up"
              onChange={(event) => {
                setTyped(event.target.value);
              }}
              onKeyDown={onKeyDown}
            />
            {/* Only when it differs, so the ordinary case says nothing. */}
            {name !== typed && (
              <span className="text-xs text-muted-foreground-subtle">
                git will take this as <BranchName>{name}</BranchName>.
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
              className="focus-ring h-9 rounded-lg border border-input bg-transparent px-3 text-base disabled:cursor-not-allowed disabled:opacity-70 md:text-sm"
            >
              {branches.map((each) => (
                <option key={each} value={each}>
                  {each}
                  {each === current ? " (here)" : ""}
                </option>
              ))}
            </select>
            {branches.length > 1 && isDirty && (
              <span className="text-xs text-muted-foreground-subtle">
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
