"use client";

import { useEffect, useState } from "react";

import { toDesignPath } from "kzkt/design/format/discover";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";

import { Workspace } from "@/components/canvas/workspace";
import { Spinner } from "@/components/ui/spinner";
import { readFile } from "@/workspace/storage/working-tree";

import type { CanvasScene } from "@/app/scenes";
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
 * The cost, named: a moment of nothing before the board appears, and no title
 * in the tab until it does. A remote-backed design pays neither, because its
 * page had the bytes before it rendered.
 */

interface LocalDesignProps {
  workspaceId: string;
  repositoryId: string;
  /** The design's identity — its path without the extension. §3 */
  design: string;
  author: { name: string; email: string };
  /** `AccountPanel`, server-rendered and handed through — see `Workspace`. */
  account: ReactNode;
}

/** What the read produced, or that it has not finished, or that there is none. */
type Opened = { kind: "reading" } | { kind: "opened"; scene: CanvasScene } | { kind: "missing" };

export function LocalDesign({
  workspaceId,
  repositoryId,
  design,
  author,
  account,
}: LocalDesignProps) {
  const [opened, setOpened] = useState<Opened>({ kind: "reading" });

  useEffect(() => {
    const mounted = { isCurrent: true };
    const designPath = toDesignPath(design);

    void readFile(workspaceId, repositoryId, designPath)
      .then((text) => {
        // Absent answers as `undefined` rather than a throw since Phase 37, so
        // the two ways there is nothing to draw are one branch again — the
        // catch below still covers a file that will not parse.
        if (text === undefined) {
          if (mounted.isCurrent) setOpened({ kind: "missing" });
          return;
        }

        const parsed = parseDesignText(text);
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
        if (mounted.isCurrent) setOpened({ kind: "opened", scene });
      })
      .catch(() => {
        // A file this browser does not have, or one that does not parse. Either
        // way there is nothing to draw, and inventing an empty design would put
        // a canvas in front of somebody that saves over nothing.
        if (mounted.isCurrent) setOpened({ kind: "missing" });
      });

    return () => {
      mounted.isCurrent = false;
    };
  }, [workspaceId, repositoryId, design, author]);

  if (opened.kind === "reading") {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
        <Spinner aria-hidden className="size-4" />
        Opening {design}…
      </div>
    );
  }

  if (opened.kind === "missing") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-base">This browser has no design called {design}.</p>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
          A local design lives in one browser. If you cleared this browser&rsquo;s storage, or
          opened this link somewhere else, there is nothing here to show.
        </p>
      </div>
    );
  }

  return <Workspace scene={opened.scene} account={account} />;
}
