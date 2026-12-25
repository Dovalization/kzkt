import { GitBranch } from "lucide-react";

import { BranchName } from "@/components/ui/branch-name";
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

const formatList = (names: readonly string[]): string =>
  new Intl.ListFormat(undefined, { style: "long", type: "conjunction" }).format(names);

interface KeptCommitDialogProps {
  /** The branch that has their version now. */
  branch: string;
  /** The branch that has the commits of this copy. */
  kept: string;
  /** Other designs that both sides changed, whose changes from here are on `kept` too. */
  otherDesigns: readonly string[];
  isWorking: boolean;
  /** Closing keeps the branch: it is local, and it stays until somebody pushes or deletes it. */
  onClose: () => void;
  onPush: () => void;
  onDelete: () => void;
}

export function KeptCommitDialog({
  branch,
  kept,
  otherDesigns,
  isWorking,
  onClose,
  onPush,
  onDelete,
}: KeptCommitDialogProps) {
  const onOpenChange = (isOpen: boolean) => {
    if (!isOpen) onClose();
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader icon={<GitBranch aria-hidden />} tone="warning">
          <DialogTitle>Your commit is on {kept}</DialogTitle>
        </DialogHeader>
        <DialogDescription>
          <BranchName>{branch}</BranchName>
          {/* Explicit, because the description dropped the space a line break left here. */}
          {" is now the repository’s version. Your commit stays on that branch, in this "}
          browser, until you push it or delete it.
          {otherDesigns.length > 0 &&
            ` It has your changes to ${formatList(otherDesigns)} too, which both sides changed.`}
        </DialogDescription>
        <DialogFooter>
          <Button variant="outline" disabled={isWorking} onClick={onClose}>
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
                The commit only <BranchName>{kept}</BranchName> has goes with it. This branch is in
                this browser only, so there is nowhere else to remove it from and nowhere to get it
                back.
              </>
            }
            confirmPhrase={kept}
            confirmLabel="Delete branch"
            pendingLabel="Deleting…"
            onConfirm={onDelete}
          />
          <Button disabled={isWorking} onClick={onPush}>
            Push it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
