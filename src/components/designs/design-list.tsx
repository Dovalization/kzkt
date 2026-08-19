"use client";

import { useTransition } from "react";
import Link from "next/link";

import { removeDesign } from "@/app/designs/actions";
import { sceneHref } from "@/app/scenes";
import { Button } from "@/components/ui/button";
import { DestructiveDialog } from "@/components/ui/dialog";
import { DesignIcon } from "@/components/ui/icons";
import { toast } from "@/components/ui/toast";

import type { DesignSummary } from "@/design/storage/designs";

interface DesignListProps {
  designs: DesignSummary[];
}

/**
 * Built once at module scope rather than per row, and left to the viewer's
 * locale — the same treatment `history-panel.tsx` gives its stamps.
 */
const editedAt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** "1 node" / "12 nodes" — the count is worth stating, and so is getting it right at one. */
const plural = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`;

interface DesignRowProps {
  design: DesignSummary;
}

export function DesignList({ designs }: DesignListProps) {
  if (designs.length === 0) {
    return (
      <p className="py-6 text-sm leading-relaxed text-muted-foreground">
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
      const result = await removeDesign(design.id);
      if (result.success) return;

      // The dialog has closed itself by now, so there is no inline surface left
      // — and a row that stays put with no word is read as a click that missed.
      toast.add({
        title: `Could not delete “${design.title}”`,
        description: result.message,
        type: "error",
      });
    });
  };

  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <Link href={sceneHref.design(design.id)} className="flex min-w-0 items-center gap-2.5">
        <DesignIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate text-base underline-offset-4 hover:underline">
          {design.title}
        </span>
      </Link>
      <DestructiveDialog
        trigger={
          <Button size="xs" variant="ghost" isPending={isPending} pendingLabel="Deleting…">
            Delete
          </Button>
        }
        title="Delete this design?"
        subject={{
          icon: <DesignIcon aria-hidden className="size-7" />,
          name: design.title,
          meta: `${plural(design.nodeCount, "node", "nodes")} · edited ${editedAt.format(design.updatedAt)}`,
        }}
        warning="This cannot be undone, and nobody can restore it for you."
        consequences="This permanently deletes the design, its full edit history, and removes access for everyone it is shared with."
        confirmPhrase={design.title}
        confirmLabel="Delete design"
        pendingLabel="Deleting…"
        isPending={isPending}
        onConfirm={handleDelete}
      />
    </li>
  );
}
