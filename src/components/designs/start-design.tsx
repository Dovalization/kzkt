"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { scenarios } from "@/components/canvas/registry";
import { OPEN_ON_FIRST_LOAD_KEY } from "@/components/canvas/title-and-location-dialog";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { createDesignWithoutRemoteFrom } from "@/workspace/storage/design-without-remote";

import { startingDesign } from "./starting-design";
import { readTakenNames } from "./taken-names";

import type { LocalStore } from "@/workspace/local-store";
import type { CommitAuthor } from "@/workspace/storage/history";

interface StartDesignProps {
  /** Checked against the registry by the page. */
  starterId: string | undefined;
  store: LocalStore;
  author: CommitAuthor;
}

/** Makes a design, then replaces this address with the design's, so Back skips this page. */
export function StartDesign({ starterId, store, author }: StartDesignProps) {
  const router = useRouter();
  const [failure, setFailure] = useState<string>();
  // React's StrictMode runs an effect twice in development, and a second run makes a second design.
  const hasStarted = useRef(false);

  useEffect(() => {
    if (hasStarted.current) return;
    hasStarted.current = true;

    const start = async (): Promise<string> => {
      const taken = await readTakenNames(store.workspaceId);
      const starting = startingDesign({
        starter: starterId === undefined ? undefined : scenarios.get(starterId),
        isTaken: (name) => taken.has(name),
        drawRandom: Math.random,
        newId: () => crypto.randomUUID(),
      });

      const created = await createDesignWithoutRemoteFrom(store.workspaceId, {
        design: starting.design,
        workload: starting.workload,
        author,
        createId: () => crypto.randomUUID(),
      });
      return sceneHref.localDesign(store.addressSegment, created.design);
    };

    void start()
      .then((href) => {
        const isBlank = starterId === undefined;
        if (isBlank) sessionStorage.setItem(OPEN_ON_FIRST_LOAD_KEY, href);
        router.replace(href);
      })
      .catch((error: unknown) => {
        setFailure(error instanceof Error ? error.message : String(error));
      });
  }, [starterId, store, author, router]);

  if (failure === undefined) return <BoardSkeleton label="New design" />;

  const retryHref = sceneHref.newDesign(starterId);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
      <p className="text-base font-semibold">The design could not be made.</p>
      <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{failure}</p>
      <Link href={retryHref} className="text-sm underline underline-offset-4">
        Try again
      </Link>
    </div>
  );
}
