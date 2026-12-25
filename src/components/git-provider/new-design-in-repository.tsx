"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { toDesignName } from "kzkt/design/format/discover";
import { FilePlus } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { BranchName } from "@/components/ui/branch-name";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogNote,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FailureMessage } from "@/components/ui/failure-message";
import { FieldLabel } from "@/components/ui/field-label";
import { Input } from "@/components/ui/input";
import { FailureAction } from "@/components/workspace/failure-action";
import { showFailure } from "@/components/workspace/show-failure";
import { GIT_PROVIDER_NAME } from "@/git-provider/config";
import { toDesignPathFromTitle } from "@/git-provider/design-path";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { createDesignInRepository } from "@/workspace/storage/new-design";

import type { Repository } from "@/git-provider/repository";
import type { AppError } from "@/shared/errors/app-error";

/**
 * A design that starts life as a commit.
 *
 * **The path is shown before it is written**, which is the one thing this
 * dialog exists to do beyond taking a name. A design in a repository is files
 * at a location somebody's colleagues will see in a diff, so choosing the name
 * and learning the directory should not be two separate discoveries.
 */

interface NewDesignInRepositoryProps {
  /** Whose browser holds the clone this lands in. */
  workspaceId: string;
  /** The author of the commit, which is a person rather than this app. */
  author: { name: string; email: string };
  repository: Repository;
  branch: string;
}

const CREATE_FAILED = "Could not create the design";

export function NewDesignInRepository({
  workspaceId,
  author,
  repository,
  branch,
}: NewDesignInRepositoryProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const titleErrorId = useId();
  const titleId = useId();
  const [title, setTitle] = useState("");
  const [failure, setFailure] = useState<AppError>();
  /** A fault of the field, which stands under it and not above the buttons. */
  const isNameTaken = failure?.code === "name-taken";
  const [isCreating, setIsCreating] = useState(false);
  const isHereRef = useRef(true);

  useEffect(() => {
    isHereRef.current = true;
    return () => {
      isHereRef.current = false;
    };
  }, []);

  const designPath = toDesignPathFromTitle(title);

  /**
   * **A commit in the clone, then a push** — where this was a Server Action
   * that read the branch head and wrote through the provider's API.
   *
   * The `stale` case it had to describe is gone with it: that was the branch
   * moving between the read and the write, which is two round trips with a gap
   * in the middle. A commit lands on whatever HEAD is, and a push that cannot
   * fast-forward says so in git's own words.
   */
  const create = async () => {
    // Enter comes here too, and a second press must not start a second design.
    if (isCreating) return;
    setIsCreating(true);
    setFailure(undefined);
    const origin = {
      gitProvider: repository.gitProvider,
      host: repository.host,
      projectPath: repository.projectPath,
    };

    try {
      await createDesignInRepository({ workspaceId, origin, branch, designPath, title, author });
    } catch (error) {
      setIsCreating(false);
      const caught = readCaughtError(error, {
        gitProviderName: GIT_PROVIDER_NAME[repository.gitProvider],
      });
      setFailure(caught);
      // A page that was left has no window to show it in.
      if (!isHereRef.current) {
        showFailure({ title: CREATE_FAILED, error: caught, repository });
      }
      return;
    }

    // A person who left the page meanwhile is not moved to the design.
    if (!isHereRef.current) return;
    router.push(
      sceneHref.repositoryDesign(repository.host, repository.projectPath, toDesignName(designPath)),
    );
  };

  const handleCreate = () => {
    void create();
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") handleCreate();
  };
  /** The window stays for as long as the design is being made. */
  const handleOpenChange = (open: boolean) => {
    if (isCreating) return;
    setIsOpen(open);
    if (open) setFailure(undefined);
  };

  const failureAction = failure && (
    <FailureAction error={failure} repository={repository} isOnRepositoryPage />
  );

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>New design</DialogTrigger>

      <DialogContent className="flex flex-col gap-4" isCloseDisabled={isCreating}>
        <DialogHeader icon={<FilePlus aria-hidden />}>
          <DialogTitle>New design in this repository</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <FieldLabel htmlFor={titleId}>Title</FieldLabel>
          <Input
            id={titleId}
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            aria-invalid={isNameTaken}
            aria-describedby={isNameTaken ? titleErrorId : undefined}
            placeholder="Checkout write path"
            autoFocus
            readOnly={isCreating}
            aria-disabled={isCreating}
            className="aria-disabled:opacity-50"
            onKeyDown={handleKeyDown}
          />
          {failure && isNameTaken && (
            <p id={titleErrorId} role="alert" className="text-sm text-destructive">
              {failure.reason} {failure.nextStep}
            </p>
          )}
          {failure && !isNameTaken && (
            <FailureMessage title={CREATE_FAILED} error={failure} action={failureAction} />
          )}
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />} disabled={isCreating}>
            Cancel
          </DialogClose>
          <Button
            onClick={handleCreate}
            isPending={isCreating}
            pendingLabel="Creating…"
            focusableWhenDisabled
          >
            Create
          </Button>
        </DialogFooter>
        <DialogNote>
          Committed to <BranchName>{branch}</BranchName> as{" "}
          <span className="font-mono">{designPath}</span>. The layout and the workload are in that
          file too.
        </DialogNote>
      </DialogContent>
    </Dialog>
  );
}
