"use client";

import { type KeyboardEvent, useState } from "react";
import { useRouter } from "next/navigation";

import { HardDrive, TriangleAlert } from "lucide-react";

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
import { toast } from "@/components/ui/toast";
import { usePersistentStorage } from "@/components/workspace/use-persistent-storage";
import { TEXT_TONE } from "@/shared/lib/colours";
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
 *
 * **It also says what the BROWSER answered, which is the half that was
 * missing.** Invariant 12 licenses durability in one browser on the condition
 * that `requestPersistentStorage` returns a denial "rather than swallowing it,
 * and the UI has to say so rather than let somebody discover it" — and until
 * now nothing in `src/` called it at all. `docs/MILESTONE-33.md` asks for it
 * here rather than as a one-time notice, because the risk is about the design
 * being made, not about the first one ever made.
 */

interface NewLocalDesignProps {
  workspaceId: string;
  /**
   * The browser's `StorageManager`, for a story that needs a denial.
   *
   * Absent in the app, where the ambient one is the only one that can prompt.
   * `usePersistentStorage` has the reasoning.
   */
  storage?: Pick<StorageManager, "persist" | "persisted">;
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

export function NewLocalDesign({ workspaceId, author, storage }: NewLocalDesignProps) {
  const router = useRouter();
  const persistentStorage = usePersistentStorage(storage);
  const [isOpen, setIsOpen] = useState(false);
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
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <HardDrive aria-hidden data-icon="inline-start" />
        New local design
      </DialogTrigger>

      <DialogContent className="flex flex-col gap-4">
        <DialogHeader>
          <DialogTitle>New design in this browser</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Input
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            aria-label="Design name"
            placeholder="Name it"
            autoFocus
            onKeyDown={onKeyDown}
          />
          <p className="text-sm leading-snug text-muted-foreground">
            Kept in this browser, with no repository behind it. Nothing else has a copy until you
            publish it — and clearing this browser&rsquo;s storage takes it with it.
          </p>

          {/*
            Only on a denial. `undefined` is the answer still in flight, and
            `granted` is the browser having agreed not to evict under space
            pressure — neither is something to warn about. What the grant does
            NOT cover is said where it is true rather than here: Safari deletes
            script-writable storage after seven days of disuse whatever the
            permission says, and a line about that on every browser would be a
            warning most readers cannot act on.

            **In the dialog rather than on the page**, which is where a warning
            about what you are ABOUT to make belongs: on the page it was a
            standing red paragraph above a list, warning about designs that
            already existed and could not be un-made.
          */}
          {persistentStorage === "denied" && (
            <p
              className={`flex items-start gap-2 text-sm leading-snug ${TEXT_TONE["status-saturated"]}`}
            >
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                This browser will not promise to keep it. It refused the storage permission, so it
                may clear this design when it needs the space. Publish it to a repository to have a
                copy anywhere else.
              </span>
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
