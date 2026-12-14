"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { toDesignPath } from "kzkt/design/format/discover";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { tryParseDesignText } from "kzkt/design/format/text";

import { Canvas } from "@/components/canvas/canvas";
import { DesignLocationProvider } from "@/components/canvas/design-location";
import { UnreadableFile } from "@/components/designs/unreadable-file";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { toast } from "@/components/ui/toast";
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
 * **The first canvas in this app with no server render**, and that is the
 * point rather than a limitation: the design is a file in IndexedDB, so no
 * Server Component can produce it and the scene has to be assembled after
 * mount. Phase 35 — designs leave the table — makes this the only kind there is,
 * so building it here for one case is the cheap version of building it there
 * for all of them. `ROADMAP.md`
 *
 * The cost, named: a moment of nothing before the board appears.
 *
 * **A remote-backed design pays it too now, and that sentence used to say the
 * opposite** — "its page had the bytes before it rendered." It did, over the
 * provider's REST API, and Phase 39.5 removed that read rather than keeping it
 * as a head start: the bytes it produced were already discarded whenever they
 * disagreed with the working copy, because a page render that overwrote the
 * tree destroyed uncommitted work once and reported "Pushed" over it. A design
 * with two sources is the sync problem the git-native arc exists to remove.
 * `repository-design.tsx` is the same shape as this file for the same reason.
 */

interface LocalDesignProps {
  workspaceId: string;
  /** The design's identity — its path without the extension. §3 It is unique in a store. */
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

export function LocalDesign({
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
     * The address, and nothing else.
     *
     * **Omitting the query IS `main`** — that is the rule, and consulting a
     * remembered branch here would break it: the same URL would open different
     * designs for two people, and one of them would be told it was the default.
     * The memory is real and lives one step earlier, in the LINKS into a
     * design — `DesignLink` in `workspace-list.tsx` — where it changes where
     * you are sent rather than what an address means.
     *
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

      // A read that threw is a repository this browser cannot read, which is
      // not a bad address, and used to look like one (A84).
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
          title: `No branch ${branch}`,
          description: "Opened the default branch instead.",
        });
        // Read here and not from `usePathname`: a rename replaces the address in place, and a
        // pathname in the effect's dependencies would open the design again at its old path.
        router.replace(window.location.pathname, { scroll: false });
      }

      if (arrival === "uncommitted") {
        toast.add({
          title: "Staying on this branch",
          description: `Uncommitted work here would be overwritten by ${branch}. Commit first.`,
        });
      }

      const text = await readFile(workspaceId, repositoryId, designPath);
      if (!mounted.isCurrent) return;

      // Absent answers as `undefined` rather than a throw since Phase 37, so
      // the two ways there is nothing to draw are one branch again — the
      // catch below still covers a file that will not parse.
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
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-base">This browser has no design called {design}.</p>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
          A design with no remote lives in one browser. If you cleared this browser&rsquo;s storage,
          or opened this link somewhere else, there is nothing here to show.
        </p>
      </div>
    );
  }

  if (opened.kind === "sealed") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-base">{design} is sealed with an earlier key.</p>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
          This browser can&rsquo;t read it. The server&rsquo;s key has changed. If it changes back,
          this browser can read it again.
        </p>
      </div>
    );
  }

  if (opened.kind === "unreadable") {
    const fileName = toDesignPath(design);
    return (
      <div className="flex h-full items-center justify-center p-8">
        <UnreadableFile
          title={`${design} could not be read.`}
          reason={opened.reason}
          fileName={fileName}
          text={opened.text}
        />
      </div>
    );
  }

  if (opened.kind === "failed") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-base">Could not open {design}.</p>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
          {opened.reason} Reload to try again.
        </p>
      </div>
    );
  }

  return (
    <DesignLocationProvider accountStore={accountStore}>
      <Canvas scene={opened.scene} account={account} />
    </DesignLocationProvider>
  );
}
