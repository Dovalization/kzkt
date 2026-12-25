"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { sceneHref } from "@/app/scenes";
import { scenarios } from "@/components/canvas/registry";
import { OPEN_ON_FIRST_LOAD_KEY } from "@/components/canvas/title-and-location-dialog";
import { Button } from "@/components/ui/button";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { DesignMessage } from "@/components/workspace/design-message";
import { FailureAction } from "@/components/workspace/failure-action";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { createDesignWithoutRemoteFrom } from "@/workspace/storage/design-without-remote";

import { startingDesign } from "./starting-design";
import { readTakenNames } from "./taken-names";

import type { AppError } from "@/shared/errors/app-error";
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
  const [error, setError] = useState<AppError>();
  // React's StrictMode runs an effect twice in development, and a second run makes a second design.
  const hasStarted = useRef(false);

  useEffect(() => {
    if (hasStarted.current || error !== undefined) return;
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
      .catch((thrown: unknown) => {
        setError(readCaughtError(thrown));
      });
  }, [starterId, store, author, router, error]);

  if (error === undefined) return <BoardSkeleton label="New design" />;

  const handleRetry = () => {
    hasStarted.current = false;
    setError(undefined);
  };
  const tryAgain = <Button onClick={handleRetry}>Try again</Button>;
  const action = <FailureAction error={error} controls={{ retry: tryAgain }} isMainAction />;
  return (
    <DesignMessage title="Could not create the design" fault="node" error={error} action={action}>
      <p>{error.reason}</p>
      <p>{error.nextStep}</p>
    </DesignMessage>
  );
}
