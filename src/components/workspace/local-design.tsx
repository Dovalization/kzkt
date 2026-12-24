"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { toDesignPath } from "kzkt/design/format/discover";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { tryParseDesignText } from "kzkt/design/format/text";

import { Canvas } from "@/components/canvas/canvas";
import { DesignLocationProvider } from "@/components/canvas/design-location";
import { COMMIT_ACTION } from "@/components/canvas/git-panel-request";
import { UnreadableFile } from "@/components/designs/unreadable-file";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { toast, toNamedMessage } from "@/components/ui/toast";
import { DesignNotice } from "@/components/workspace/design-notice";
import { OneTab } from "@/components/workspace/one-tab";
import { toDesignLockName } from "@/workspace/storage/design-turn";
import { writeRecentDesign } from "@/workspace/storage/recent";
import { ensureOnBranch } from "@/workspace/storage/refs";
import { readFile } from "@/workspace/storage/working-tree";
import { findDesignRepository, isReadableRepository } from "@/workspace/storage/workspace";

import type { CanvasScene } from "@/app/scenes";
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
  | { kind: "failed"; reason: string }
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

      const arrival = await ensureOnBranch(workspaceId, repositoryId, branch).catch(
        (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
      );
      if (!mounted.isCurrent) return;

      if (arrival instanceof Error) {
        setOpened({ kind: "failed", reason: arrival.message });
        return;
      }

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
          setOpened({ kind: "failed", reason: `This repository has no branch ${branch}.` });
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

    void open().catch(() => {
      // A repository this browser does not have. There is nothing to draw, and inventing an empty
      // design would put a canvas in front of somebody that saves over nothing.
      if (mounted.isCurrent) setOpened({ kind: "missing" });
    });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, design, author, wanted, router]);

  if (opened.kind === "reading") return <BoardSkeleton label={design} />;

  if (opened.kind === "missing") {
    return (
      <DesignNotice title={`This browser has no design called ${design}.`}>
        A design with no remote lives in one browser. If you cleared this browser&rsquo;s storage,
        or opened this link somewhere else, there is nothing here to show.
      </DesignNotice>
    );
  }

  if (opened.kind === "sealed") {
    return (
      <DesignNotice title={`${design} is sealed with an earlier key.`}>
        This browser can&rsquo;t read it. The server&rsquo;s key has changed. If it changes back,
        this browser can read it again.
      </DesignNotice>
    );
  }

  if (opened.kind === "unreadable") {
    const fileName = toDesignPath(design);
    return (
      <main className="flex h-full items-center justify-center p-8">
        <UnreadableFile
          title={`${design} could not be read.`}
          reason={opened.reason}
          fileName={fileName}
          text={opened.text}
        />
      </main>
    );
  }

  if (opened.kind === "failed") {
    return (
      <DesignNotice title={`Could not open ${design}.`}>
        {opened.reason} Reload to try again.
      </DesignNotice>
    );
  }

  return (
    <DesignLocationProvider accountStore={accountStore}>
      <Canvas scene={opened.scene} account={account} />
    </DesignLocationProvider>
  );
}
