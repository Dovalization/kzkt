"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { toDesignName } from "kzkt/design/format/discover";

import { createDesignInRepository } from "@/app/repositories/actions";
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
  repository: Repository;
  branch: string;
}

export function NewDesignInRepository({ repository, branch }: NewDesignInRepositoryProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [isCreating, startCreating] = useTransition();

  const designPath = designPathForTitle(title);

  const create = () => {
    startCreating(async () => {
      const result = await createDesignInRepository(
        {
          gitProvider: repository.gitProvider,
          host: repository.host,
          projectPath: repository.projectPath,
          designPath,
          branch,
        },
        title,
      );

      if (!result.success) {
        setFailure(result.message);
        return;
      }

      setIsOpen(false);
      router.push(
        sceneHref.repositoryDesign(
          repository.gitProvider,
          repository.host,
          repository.projectPath,
          toDesignName(result.data.designPath),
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
