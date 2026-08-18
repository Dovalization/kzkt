"use client";

import { useTransition } from "react";
import Link from "next/link";

import { removeDesign } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";

import type { DesignSummary } from "@/design/storage/designs";

interface DesignListProps {
  designs: DesignSummary[];
}

interface DesignRowProps {
  design: DesignSummary;
}

export function DesignList({ designs }: DesignListProps) {
  if (designs.length === 0) {
    return (
      <p className="text-base leading-relaxed text-muted-foreground">
        Nothing saved yet. Every design lives in your account and follows you across devices.
      </p>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border border-y border-border">
      {designs.map((design) => (
        <DesignRow key={design.id} design={design} />
      ))}
    </ul>
  );
}

function DesignRow({ design }: DesignRowProps) {
  const [isPending, startTransition] = useTransition();

  const handleDelete = () => {
    startTransition(async () => {
      await removeDesign(design.id);
    });
  };

  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <Link href={sceneHref.design(design.id)} className="flex min-w-0 flex-col">
        <span className="truncate text-base underline-offset-4 hover:underline">
          {design.title}
        </span>
      </Link>
      <DestructiveDialog
        trigger={
          <Button size="xs" variant="ghost" disabled={isPending}>
            {isPending ? "Deleting…" : "Delete"}
          </Button>
        }
        title={`Delete “${design.title}”?`}
        description="This deletes the design and everything recorded about it — its history, and every collaborator's access. It cannot be undone."
        confirmPhrase={design.title}
        confirmLabel="Delete design"
        pendingLabel="Deleting…"
        isPending={isPending}
        onConfirm={handleDelete}
      />
    </li>
  );
}
