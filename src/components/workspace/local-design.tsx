"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { toDesignPath } from "kzkt/design/format/discover";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { tryParseDesignText } from "kzkt/design/format/text";

import { sceneHref } from "@/app/scenes";
import { Canvas } from "@/components/canvas/canvas";
import { DesignLocationProvider } from "@/components/canvas/design-location";
import { COMMIT_ACTION } from "@/components/canvas/git-panel-request";
import { PageLink } from "@/components/ui/page-message";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { toast, toNamedMessage } from "@/components/ui/toast";
import {
  DesignMessage,
  DesignNotOpened,
  UnreadableDesign,
} from "@/components/workspace/design-message";
import { OneTab } from "@/components/workspace/one-tab";
import { AppFailure } from "@/shared/errors/app-failure";
import { readCaughtError, toAppError } from "@/shared/errors/to-app-error";
import { SHARED_STORE } from "@/workspace/local-store";
import { toDesignLockName } from "@/workspace/storage/design-turn";
import { writeRecentDesign } from "@/workspace/storage/recent";
import { ensureOnBranch } from "@/workspace/storage/refs";
import { readFile } from "@/workspace/storage/working-tree";
import { findDesignRepository, isReadableRepository } from "@/workspace/storage/workspace";

import type { CanvasScene } from "@/app/scenes";
import type { AppError } from "@/shared/errors/app-error";
import type { LocalStore } from "@/workspace/local-store";
import type { ReactNode } from "react";

/**
 * A design that lives in this browser and nowhere else, on the canvas.
 *
 * There is no server render: the design is a file in IndexedDB, so the scene is
 * assembled after mount.
 */

interface LocalDesignProps {
  workspaceId: string;
  design: string;
  author: { name: string; email: string };
  /** `AccountPanel`, server-rendered and handed through — see `Canvas`. */
  account: ReactNode;
  /** The signed-in account's own store, which a design in the shared store can move to. */
  accountStore: LocalStore | undefined;
}

/** What the read produced, or that it has not finished, or that there is none, or that it failed. */
type Opened =
  | { kind: "reading" }
  | { kind: "opened"; scene: CanvasScene }
  | { kind: "missing" }
  | { kind: "sealed" }
  | { kind: "failed"; error: AppError }
  | { kind: "unreadable"; text: string; reason: string };

export function LocalDesign(props: LocalDesignProps) {
  const { workspaceId, design } = props;
  const lockName = toDesignLockName({ workspaceId, designPath: toDesignPath(design) });
  return (
    <OneTab thing="design" lockName={lockName} label={design}>
      <LocalDesignInTurn {...props} />
    </OneTab>
  );
}

function LocalDesignInTurn({
  workspaceId,
  design,
  author,
  account,
  accountStore,
}: LocalDesignProps) {
  const [opened, setOpened] = useState<Opened>({ kind: "reading" });
  /*
   * The branch is part of the address, so it is read here rather than pushed
   * down: `readFile` reads whatever HEAD points at, and which commit that is
   * has to be settled BEFORE the file is read or the canvas draws one branch's
   * design and reports another's.
   */
  const wanted = useSearchParams().get("branch");
  const router = useRouter();
  const [attemptCount, setAttemptCount] = useState(0);
  const handleRetry = () => {
    setOpened({ kind: "reading" });
    setAttemptCount(attemptCount + 1);
  };

  useEffect(() => {
    const mounted = { isCurrent: true };
    const designPath = toDesignPath(design);

    /*
     * `main` is safe as the fallback here in a way it would not be for a
     * remote-backed design: `initRepository` starts every local repository on
     * it, so there is always one. `ensureOnBranch` refuses a branch that does
     * not exist and a tree with uncommitted work in it, which is what makes a
     * stale link harmless.
     */
    const branch = wanted ?? "main";

    const open = async (): Promise<void> => {
      const repositoryId = await findDesignRepository(workspaceId, design);
      if (!mounted.isCurrent) return;
      if (repositoryId === undefined) {
        setOpened({ kind: "missing" });
        return;
      }

      if (!(await isReadableRepository(workspaceId, repositoryId))) {
        if (mounted.isCurrent) setOpened({ kind: "sealed" });
        return;
      }

      const arrival = await ensureOnBranch(workspaceId, repositoryId, branch);
      if (!mounted.isCurrent) return;

      /*
       * A branch this repository does not have is a bad address — a link
       * that outlived the branch it named, or one somebody typed. Sending it
       * back to the default is the only place it can go, and saying so is
       * what stops the design silently being a different one than the URL
       * asked for.
       *
       * Only an address that named the branch has somewhere to go back to.
       * With no query the address already means `main`, and replacing it with
       * itself ran this effect again, without end (A84).
       */
      if (arrival === "missing") {
        if (wanted === null) {
          const error = toAppError(new AppFailure("branch-missing", { branch }));
          setOpened({ kind: "failed", error });
          return;
        }
        toast.add({
          ...toNamedMessage({
            action: "Could not find",
            name: branch,
            thing: "the branch",
            sentence: "Opened the default branch instead.",
          }),
          type: "warning",
        });
        // Read here and not from `usePathname`: a rename replaces the address in place, and a
        // pathname in the effect's dependencies would open the design again at its old path.
        router.replace(window.location.pathname, { scroll: false });
      }

      if (arrival === "uncommitted") {
        toast.add({
          title: "Staying on this branch",
          description: "A switch would lose your changes.",
          type: "warning",
          actionProps: COMMIT_ACTION,
        });
      }

      const text = await readFile(workspaceId, repositoryId, designPath);
      if (!mounted.isCurrent) return;

      if (text === undefined) {
        setOpened({ kind: "missing" });
        return;
      }

      const parsed = tryParseDesignText(text);
      if (parsed.kind === "unreadable") {
        setOpened({ kind: "unreadable", text, reason: parsed.reason });
        return;
      }
      const scene: CanvasScene = {
        name: "design",
        design: {
          // The design's ADDRESS rather than a row id, the same way a
          // remote-backed one carries where it lives.
          id: `${repositoryId}:${designPath}`,
          design: fromDesignDocument(parsed.document),
          workload: toWorkload(parsed.document),
          // No `remote`, which is the whole difference. Absent is a real
          // state: a repository with zero destinations.
          repository: { repositoryId, workspaceId, designPath, author },
        },
      };
      writeRecentDesign(workspaceId, repositoryId, design, Date.now());
      setOpened({ kind: "opened", scene });
    };

    // Not "missing": the design may well be there, and only the read of it failed.
    void open().catch((error: unknown) => {
      if (mounted.isCurrent) setOpened({ kind: "failed", error: readCaughtError(error) });
    });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, design, author, wanted, router, attemptCount]);

  if (opened.kind === "reading") return <BoardSkeleton label={design} />;

  const isShared = workspaceId === SHARED_STORE.workspaceId;
  const designsHref = isShared
    ? sceneHref.localStore(SHARED_STORE.addressSegment)
    : sceneHref.designs();
  const allDesigns = (
    <PageLink href={designsHref} isMain>
      All designs
    </PageLink>
  );

  if (opened.kind === "missing") {
    return (
      <DesignMessage title="Design not found" fault="missing" action={allDesigns}>
        <p>
          <b>{design}</b> is not in this browser.
        </p>
        <p>It may have a new name, or be in another browser.</p>
      </DesignMessage>
    );
  }

  if (opened.kind === "sealed") {
    return (
      <DesignMessage title="Could not open the design" fault="node" action={allDesigns}>
        <p>
          <b>{design}</b> is locked with an earlier key of the server.
        </p>
        <p>It opens again if that key comes back.</p>
      </DesignMessage>
    );
  }

  if (opened.kind === "unreadable") {
    const fileName = toDesignPath(design);
    return (
      <UnreadableDesign
        name={design}
        fileName={fileName}
        text={opened.text}
        reason={opened.reason}
      />
    );
  }

  if (opened.kind === "failed") {
    return (
      <DesignNotOpened
        design={design}
        error={opened.error}
        designsHref={designsHref}
        onRetry={handleRetry}
      />
    );
  }

  return (
    <DesignLocationProvider accountStore={accountStore}>
      <Canvas scene={opened.scene} account={account} />
    </DesignLocationProvider>
  );
}
