"use client";

import { type KeyboardEvent, useState } from "react";
import { useRouter } from "next/navigation";

import { HardDrive } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { createScratchDesign } from "@/workspace/storage/scratch";

/**
 * Start a design that lives in this browser and nowhere else.
 *
 * **The one thing that creates a repository with no remote**, which
 * `docs/MILESTONE-32.md` decided was a repository rather than an absence and
 * then could not reach, because every design still arrived from a provider.
 *
 * It says what it costs, next to the button rather than after it. A design with
 * no remote is durable in one browser: no sync, no sharing, no recovery from a
 * cleared profile — and somebody should know that before they start rather than
 * discover it. `docs/MILESTONE-32.md`'s risk section asks for exactly this.
 *
 * **Not what "New design" does elsewhere.** That still creates a Postgres
 * design, deliberately: making local the default belongs after the migration
 * rather than before it, so there are not two kinds of new design to migrate.
 */

interface NewLocalDesignProps {
  workspaceId: string;
  /**
   * Who the first commit says wrote it.
   *
   * The same value a remote-backed design carries, and for the same reason:
   * Phase 29 settled that a commit says the USER wrote it, and a local commit
   * has no token to act under — so the identity travels as a value read from
   * the session on the server.
   */
  author: { name: string; email: string };
}

export function NewLocalDesign({ workspaceId, author }: NewLocalDesignProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const create = () => {
    setIsCreating(true);
    void createScratchDesign(workspaceId, {
      title,
      author,
      id: () => crypto.randomUUID(),
    })
      .then(({ repositoryId, design }) => {
        router.push(sceneHref.localDesign(repositoryId, design));
      })
      .catch(() => {
        toast.add({ title: "That design could not be created", type: "error" });
        setIsCreating(false);
      });
  };

  /** Enter names it, the way it does in every other single-field control here. */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") create();
  };

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          aria-label="Design name"
          placeholder="Name it"
          className="w-64"
          onKeyDown={onKeyDown}
        />
        <Button variant="outline" onClick={create} isPending={isCreating} pendingLabel="Creating…">
          <HardDrive aria-hidden data-icon="inline-start" />
          New local design
        </Button>
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Kept in this browser, with no repository behind it. Nothing else has a copy until you
        publish it — and clearing this browser&rsquo;s storage takes it with it.
      </p>
    </section>
  );
}
