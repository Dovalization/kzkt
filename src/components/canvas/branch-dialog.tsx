"use client";

import { useId, useRef, useState } from "react";

import { GitBranchPlus } from "lucide-react";

import { openGitPanel } from "@/components/canvas/git-panel-request";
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
import { FailureMessage } from "@/components/ui/failure-message";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FailureAction } from "@/components/workspace/failure-action";
import { showFailure } from "@/components/workspace/show-failure";
import { toBranchName } from "@/git-provider/commit-message";
import { readCaughtError } from "@/shared/errors/to-app-error";

import type { AppError } from "@/shared/errors/app-error";
import type { KeyboardEvent, ReactElement } from "react";

/**
 * Naming a branch, with the derived name already in the field.
 *
 * From another branch than the current one, a checkout needs a clean tree: `git branch` only moves HEAD
 * and leaves the files on disk, but anywhere else the files have to be rewritten.
 */

/** git refuses a name that is taken, and that is a fault of the field and not of the whole action. */
const findNameRefusal = (name: string, branches: string[]): string | undefined =>
  branches.includes(name)
    ? `There is already a branch called ${name}. Give this one another name.`
    : undefined;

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
  onStart: (name: string, from: string) => Promise<void>;
  /** For a branch that was made and not switched to. */
  onSwitch: (name: string) => void;
}

interface BranchFailure {
  title: string;
  error: AppError;
  /** The one that was asked for. The field can have another name by now. */
  branch: string;
}

export function BranchDialog({
  trigger,
  current,
  branches,
  isDirty,
  suggested,
  onStart,
  onSwitch,
}: BranchDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [typed, setTyped] = useState(suggested);
  const [from, setFrom] = useState(current);
  const [nameFault, setNameFault] = useState<string>();
  const [failure, setFailure] = useState<BranchFailure>();
  const [isCreating, setIsCreating] = useState(false);
  const isOpenRef = useRef(false);

  const clearFaults = () => {
    setNameFault(undefined);
    setFailure(undefined);
  };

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
      clearFaults();
    }
    setIsOpen(open);
    isOpenRef.current = open;
  };

  const name = toBranchName(typed);
  const nameErrorId = useId();
  const fromLabelId = useId();
  const isNameWrong = nameFault !== undefined;

  const onSubmit = () => {
    if (isCreating) return;
    clearFaults();
    const refusal = findNameRefusal(name, branches);
    if (refusal !== undefined) {
      setNameFault(refusal);
      return;
    }
    setIsCreating(true);
    void onStart(name, from)
      .then(() => {
        onOpenChange(false);
      })
      .catch((thrown: unknown) => {
        const error = readCaughtError(thrown);
        const title =
          error.code === "branch-not-switched"
            ? "Could not switch to the branch"
            : "Could not create the branch";
        setFailure({ title, error, branch: name });
        // A dialog that was closed in the meantime cannot show it.
        if (!isOpenRef.current) {
          showFailure({ title, error });
        }
      })
      .finally(() => {
        setIsCreating(false);
      });
  };

  const onFromChange = (next: unknown) => {
    setFrom(String(next));
  };
  // The name that the list and the closed field show, with "(here)" on the current branch.
  const branchItems = Object.fromEntries(
    branches.map((branch) => [branch, branch === current ? `${branch} (here)` : branch]),
  );

  /** Return submits, so the suggested name is one keystroke away. */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") onSubmit();
  };

  const handleSwitch = () => {
    onOpenChange(false);
    if (failure) onSwitch(failure.branch);
  };
  const handleCommit = () => {
    onOpenChange(false);
    openGitPanel();
  };
  const commitControl = (
    <Button variant="outline" size="sm" onClick={handleCommit}>
      Commit
    </Button>
  );
  const switchControl = (
    <Button variant="outline" size="sm" onClick={handleSwitch}>
      Switch branch
    </Button>
  );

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
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1">
              <span className="text-sm text-muted-foreground">Name</span>
              <Input
                autoFocus
                value={typed}
                placeholder="scale-up"
                aria-invalid={isNameWrong}
                aria-describedby={isNameWrong ? nameErrorId : undefined}
                onChange={(event) => {
                  setTyped(event.target.value);
                }}
                onKeyDown={onKeyDown}
              />
            </label>
            {isNameWrong && (
              <p id={nameErrorId} role="alert" className="text-sm text-destructive">
                {nameFault}
              </p>
            )}
            {/* Only when it differs, so the ordinary case says nothing. */}
            {name !== typed && (
              <span className="text-xs text-muted-foreground-subtle">
                git will take this as <BranchName>{name}</BranchName>.
              </span>
            )}
          </div>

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
          <div className="flex flex-col gap-1">
            <span id={fromLabelId} className="text-sm text-muted-foreground">
              From
            </span>
            <Select
              items={branchItems}
              value={from}
              disabled={branches.length <= 1 || isDirty}
              onValueChange={onFromChange}
            >
              <SelectTrigger
                aria-labelledby={fromLabelId}
                className="w-full data-[size=default]:h-9"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(branchItems).map(([branch, name]) => (
                  <SelectItem key={branch} value={branch}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {branches.length > 1 && isDirty && (
              <span className="text-xs text-muted-foreground-subtle">
                Commit first to start from another branch — a checkout would overwrite these files.
              </span>
            )}
          </div>
        </div>

        {failure && (
          <FailureMessage
            title={failure.title}
            error={failure.error}
            action={
              <FailureAction
                error={failure.error}
                controls={{ "switch-branch": switchControl, commit: commitControl }}
              />
            }
          />
        )}

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button onClick={onSubmit} isPending={isCreating} pendingLabel="Creating…">
            Create branch
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
