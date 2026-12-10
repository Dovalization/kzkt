"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";

import { sceneHref } from "@/app/scenes";
import { UnsavedActions } from "@/components/canvas/unsaved-actions";
import { Workspace } from "@/components/canvas/workspace";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { parseUnsavedSnapshot, readUnsavedSnapshot } from "@/design/storage/unsaved";

import type { CanvasScene } from "@/app/scenes";
import type { ReactNode } from "react";

interface UnsavedDesignProps {
  name: string;
  /** `AccountPanel`, server-rendered and handed through — see `Workspace`. */
  account: ReactNode;
}

/** Another tab's writes never reach this one's `sessionStorage`, so there is nothing to hear. */
const subscribeToNothing = (): (() => void) => () => undefined;

/** A visitor's design, read from the tab once it hydrates, because the server cannot see the tab. */
export function UnsavedDesign({ name, account }: UnsavedDesignProps) {
  const snapshot = useSyncExternalStore(
    subscribeToNothing,
    () => readUnsavedSnapshot(window.sessionStorage, name),
    () => undefined,
  );
  const read = useMemo(
    () => (snapshot === undefined ? undefined : parseUnsavedSnapshot(snapshot)),
    [snapshot],
  );

  if (read === undefined) return <BoardSkeleton label={name} />;

  if (read.kind !== "found") {
    const message =
      read.kind === "missing"
        ? "This design is kept in another tab, and it is not saved."
        : "This tab cannot read the design it kept.";
    const detail =
      read.kind === "missing"
        ? "A design with no account lives in the tab that made it, until that tab closes."
        : read.reason;
    const wayBack =
      read.kind === "missing"
        ? "A new tab starts with nothing. Go back to the tab where you made it."
        : undefined;
    const newDesignHref = sceneHref.newDesign();

    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-base">{message}</p>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{detail}</p>
        {wayBack && (
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{wayBack}</p>
        )}
        <Link href={newDesignHref} className="text-sm underline underline-offset-4">
          Start a new design
        </Link>
      </div>
    );
  }

  const scene: CanvasScene = {
    name: "design",
    design: {
      id: name,
      design: read.unsaved.design,
      workload: read.unsaved.workload,
      unsaved: { name },
    },
  };
  const actions = <UnsavedActions name={name} />;

  return <Workspace scene={scene} account={account} actions={actions} />;
}
