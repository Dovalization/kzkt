"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { createDesign } from "@/app/designs/actions";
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

/**
 * The rate a fresh design starts at, matching `createDefaultWorkload`.
 *
 * Shown rather than assumed. A design opened at somebody else's idea of busy
 * reads as wrong before you have touched anything, and the number is the first
 * thing most people would change.
 */
const DEFAULT_RPS = 2000;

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
 */
export function NewDesignButton() {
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
      const result = await createDesign({ title: title.trim(), rps: rate });
      if (!result.success) {
        setError(result.message);
        return;
      }

      // Straight into it. Creating a thing and being left where you were is
      // the half of the old flow people actually noticed.
      setIsOpen(false);
      router.push(sceneHref.design(result.data.id));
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
