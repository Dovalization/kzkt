"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { toDesignName } from "kzkt/design/format/discover";
import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { createSeedDesign } from "kzkt/design/new-design";
import { createDefaultWorkload } from "kzkt/simulation/workload";

import { sceneHref } from "@/app/scenes";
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
import { designPathForTitle } from "@/git-provider/design-path";
import { commit } from "@/workspace/storage/history";
import { pushBranch } from "@/workspace/storage/remote";
import { writeFile } from "@/workspace/storage/working-tree";
import { openWorkingCopy } from "@/workspace/storage/workspace";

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
  repositoryId: string;
  /** The author of the commit, which is a person rather than this app. */
  author: { name: string; email: string };
  repository: Repository;
  branch: string;
}

export function NewDesignInRepository({
  workspaceId,
  repositoryId,
  author,
  repository,
  branch,
}: NewDesignInRepositoryProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [isCreating, startCreating] = useTransition();

  const designPath = designPathForTitle(title);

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
        await openWorkingCopy(workspaceId, repositoryId, origin, branch);

        const design = createSeedDesign(
          () => crypto.randomUUID(),
          title.trim() || "Untitled design",
        );
        const workload = createDefaultWorkload(design.nodes[0]?.id ?? "any");

        await writeFile(
          workspaceId,
          repositoryId,
          designPath,
          toDesignText(toDesignDocument(design, workload)),
        );
        // An authored message rather than `wip:`, because this one IS an event
        // somebody will meet in a log: the design started here.
        await commit(workspaceId, repositoryId, `Add design: ${design.title}`, author);
        await pushBranch(workspaceId, repositoryId, branch);
      } catch (error) {
        setFailure(error instanceof Error ? error.message : "That design could not be created.");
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
        <DialogHeader>
          <DialogTitle>New design in this repository</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Input
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            aria-label="Design name"
            placeholder="Checkout write path"
            autoFocus
          />
          <p className="text-sm leading-snug text-muted-foreground">
            Committed to <span className="font-mono">{branch}</span> as{" "}
            <span className="font-mono">{designPath}</span>, beside its layout and workload.
          </p>
          {failure && <p className="text-sm text-destructive">{failure}</p>}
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
