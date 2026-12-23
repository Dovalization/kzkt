"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { toDesignName } from "kzkt/design/format/discover";
import { FilePlus } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { BranchName } from "@/components/ui/branch-name";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toDesignPathFromTitle } from "@/git-provider/design-path";
import { DesignNameTakenError } from "@/workspace/design-name-taken";
import { createDesignInRepository } from "@/workspace/storage/new-design";

import type { Repository } from "@/git-provider/repository";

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

export function NewDesignInRepository({
  workspaceId,
  author,
  repository,
  branch,
}: NewDesignInRepositoryProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const titleErrorId = useId();
  const [title, setTitle] = useState("");
  /** `isNameTaken` marks a fault of the field, which keeps the title bar neutral. */
  const [failure, setFailure] = useState<{ reason: string; isNameTaken: boolean } | null>(null);
  const [isCreating, startCreating] = useTransition();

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
  const create = () => {
    startCreating(async () => {
      const origin = {
        gitProvider: repository.gitProvider,
        host: repository.host,
        projectPath: repository.projectPath,
      };

      try {
        await createDesignInRepository({ workspaceId, origin, branch, designPath, title, author });
      } catch (error) {
        setFailure({
          reason: error instanceof Error ? error.message : "That design could not be created.",
          isNameTaken: error instanceof DesignNameTakenError,
        });
        return;
      }

      setIsOpen(false);
      router.push(
        sceneHref.repositoryDesign(
          repository.host,
          repository.projectPath,
          toDesignName(designPath),
        ),
      );
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>New design</DialogTrigger>

      <DialogContent className="flex flex-col gap-4">
        <DialogHeader
          icon={<FilePlus aria-hidden />}
          tone={failure && !failure.isNameTaken ? "destructive" : "neutral"}
        >
          <DialogTitle>New design in this repository</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Input
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            aria-label="Title"
            aria-invalid={failure?.isNameTaken}
            aria-describedby={failure?.isNameTaken ? titleErrorId : undefined}
            placeholder="Checkout write path"
            autoFocus
          />
          {failure?.isNameTaken && (
            <p id={titleErrorId} role="alert" className="text-sm text-destructive">
              {failure.reason}
            </p>
          )}
          <p className="text-sm leading-snug text-muted-foreground">
            Committed to <BranchName>{branch}</BranchName> as{" "}
            <span className="font-mono">{designPath}</span>. The layout and the workload are in that
            file too.
          </p>
          {failure && !failure.isNameTaken && (
            <p role="alert" className="text-sm text-destructive">
              {failure.reason}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button onClick={create} isPending={isCreating} pendingLabel="Creating…">
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
