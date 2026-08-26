"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { newDesignFrom } from "kzkt/design/new-design";

import { sceneHref } from "@/app/scenes";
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
import { createScratchDesignFrom } from "@/workspace/storage/scratch";

/**
 * The rate a fresh design starts at, matching `createDefaultWorkload`.
 *
 * Shown rather than assumed. A design opened at somebody else's idea of busy
 * reads as wrong before you have touched anything, and the number is the first
 * thing most people would change.
 */
const DEFAULT_RPS = 2000;

interface NewDesignButtonProps {
  workspaceId: string;
  /**
   * Who the first commit says wrote it — the same value `NewLocalDesign`
   * carries, and for the same reason: Phase 29 settled that a commit says the
   * USER wrote it, and a local commit has no token to act under.
   */
  author: { name: string; email: string };
}

/**
 * Naming a design before it exists.
 *
 * It used to create an "Untitled design" on click and leave you on the list,
 * which got both halves wrong: the document had no name until you found where
 * to change it, and the thing you just made was somewhere off screen.
 *
 * Two fields and no more. What this is called and roughly how much traffic it
 * takes are the two things a person already knows when they start; everything
 * else about a design is discovered by building it, which is the product's
 * premise and the reason this is not a wizard.
 *
 * `useTransition` rather than a hand-rolled `isSaving` flag -- the pending
 * state and the work cannot fall out of step, and an error path that forgets to
 * reset it cannot exist.
 *
 * **It makes a repository now, not a row.** Phase 35 took designs out of
 * Postgres, so this writes a design into a local git repository in this browser
 * — `createScratchDesignFrom`, which Phase 33 already built for the workspace's
 * own button. There is no Server Action left in this path at all, which is why
 * the seeding happens here: `newDesignFrom` is pure, and the thing that used to
 * call it lived on the server only because the write did.
 *
 * A design that starts here has no remote and says so; **Publish to a
 * repository** gives it one.
 */
export function NewDesignButton({ workspaceId, author }: NewDesignButtonProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [rps, setRps] = useState(String(DEFAULT_RPS));
  const [error, setError] = useState<string | undefined>();
  const [isPending, startTransition] = useTransition();

  const rate = Number(rps);
  // Disabled rather than validated on submit: the button is the only way out
  // of this dialog, and a rule you meet by pressing something is a rule you
  // learn by failing.
  const canCreate = title.trim() !== "" && Number.isFinite(rate) && rate >= 1;

  const create = () => {
    setError(undefined);
    startTransition(async () => {
      const mint = () => crypto.randomUUID();
      const { design, workload } = newDesignFrom({ title: title.trim(), rps: rate }, mint);

      try {
        const created = await createScratchDesignFrom(workspaceId, {
          design,
          workload,
          author,
          id: mint,
        });

        // Straight into it. Creating a thing and being left where you were is
        // the half of the old flow people actually noticed.
        setIsOpen(false);
        router.push(sceneHref.localDesign(created.repositoryId, created.design));
      } catch (cause) {
        // The reason travels, because "could not create it" is the same
        // sentence for a quota, a refused database and a bug in this code.
        setError(
          `That design could not be created: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button size="sm" />}>New design</DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New design</DialogTitle>
          <DialogDescription>
            Both can be changed later — the name from the canvas header, the traffic from the bar
            above the board.
          </DialogDescription>
        </DialogHeader>

        {/* Wrapping `label`s, matching `param-field` — the inspector's own
            field shape, so a form in a dialog and a form in a panel are one
            pattern rather than two. */}
        <div className="flex flex-col gap-4 py-2">
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">Name</span>
            <Input
              autoFocus
              value={title}
              placeholder="Checkout path"
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
              Traffic
              <span className="font-mono text-muted-foreground-subtle">rps</span>
            </span>
            <Input
              inputMode="numeric"
              value={rps}
              onChange={(event) => {
                setRps(event.target.value);
              }}
            />
            <span className="text-sm text-muted-foreground-subtle">
              What enters the design. The slider above the board multiplies it.
            </span>
          </label>

          {error !== undefined && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button
            disabled={!canCreate}
            isPending={isPending}
            pendingLabel="Creating…"
            onClick={create}
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
