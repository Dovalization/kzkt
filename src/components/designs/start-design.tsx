"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { scenarios } from "@/components/canvas/registry";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { writeUnsavedDesign } from "@/design/storage/unsaved";
import { createScratchDesignFrom } from "@/workspace/storage/scratch";

import { startingDesign } from "./starting-design";
import { readTakenNames } from "./taken-names";

import type { LocalStore } from "@/workspace/local-store";
import type { CommitAuthor } from "@/workspace/storage/history";

interface StartDesignProps {
  /** Checked against the registry by the page. */
  starterId: string | undefined;
  /** Absent for a visitor, whose design the tab keeps. */
  workspace: { store: LocalStore; author: CommitAuthor } | undefined;
}

/** Makes a design, then replaces this address with the design's, so Back skips this page. */
export function StartDesign({ starterId, workspace }: StartDesignProps) {
  const router = useRouter();
  const [failure, setFailure] = useState<string>();
  // React's StrictMode runs an effect twice in development, and a second run makes a second design.
  const hasStarted = useRef(false);

  useEffect(() => {
    if (hasStarted.current) return;
    hasStarted.current = true;

    const start = async (): Promise<string> => {
      const taken = await readTakenNames(workspace?.store.workspaceId);
      const starting = startingDesign({
        starter: starterId === undefined ? undefined : scenarios.get(starterId),
        isTaken: (name) => taken.has(name),
        drawRandom: Math.random,
        newId: () => crypto.randomUUID(),
      });

      if (workspace === undefined) {
        const saved = writeUnsavedDesign(window.sessionStorage, starting.name, starting);
        if (!saved.success) throw new Error(saved.message);
        return sceneHref.unsavedDesign(starting.name);
      }

      const created = await createScratchDesignFrom(workspace.store.workspaceId, {
        design: starting.design,
        workload: starting.workload,
        author: workspace.author,
        id: () => crypto.randomUUID(),
      });
      return sceneHref.localDesign(workspace.store.addressSegment, created.design);
    };

    void start()
      .then((href) => {
        router.replace(href);
      })
      .catch((error: unknown) => {
        setFailure(error instanceof Error ? error.message : String(error));
      });
  }, [starterId, workspace, router]);

  if (failure === undefined) return <BoardSkeleton label="New design" />;

  const retryHref = sceneHref.newDesign(starterId);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      <p className="text-base">The design could not be made.</p>
      <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{failure}</p>
      <Link href={retryHref} className="text-sm underline underline-offset-4">
        Try again
      </Link>
    </div>
  );
}
