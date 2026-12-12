"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { tryParseDesignText } from "kzkt/design/format/text";

import { Workspace } from "@/components/canvas/workspace";
import { UnreadableFile } from "@/components/designs/unreadable-file";
import { ProvenanceNote } from "@/components/git-provider/provenance-note";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { toast } from "@/components/ui/toast";
import { writeConvertedFile } from "@/components/workspace/converted-file";
import { writeRecentDesign } from "@/workspace/storage/recent";
import { ensureOnBranch, readRemoteTrackingOid } from "@/workspace/storage/refs";
import { readFile } from "@/workspace/storage/working-tree";
import { ensureClone, pullBranch } from "@/workspace/storage/workspace";

import type { CanvasScene } from "@/app/scenes";
import type { RepositoryOrigin } from "@/workspace/repository";
import type { ReactNode } from "react";

/**
 * A design in a repository, on the canvas, read from the clone.
 *
 * **The server used to build this scene and no longer can.** Through Phase 39
 * the page read the design file through the provider's REST API, parsed it
 * server-side, and handed the board a finished scene — which was the only way
 * to have any content at all, because the browser could not reach a repository.
 * It can now, so there are two places a design's bytes could come from, and two
 * is the sync-bug factory the whole git-native arc exists to avoid. The clone
 * is the one that can be committed to, so the clone is the one that draws.
 *
 * **The cost, named, because `local-design.tsx` names the same one.** A moment
 * of nothing before the board appears, and no title in the tab until it does.
 * It is paid on a COLD open — a direct link to a design in a repository this
 * browser has never seen — and browsing the repository first pays it there
 * instead, which is the common path. Phase 39.5 has the
 * measurement that made that trade: 853 ms and 36 KB for a clone, against two
 * provider round trips per design on every open, forever.
 */

interface RepositoryDesignProps {
  workspaceId: string;
  repositoryId: string;
  origin: RepositoryOrigin;
  /** The design's path in the repository, with its extension. */
  designPath: string;
  /** What a design is called — its path without the extension. §3 */
  design: string;
  defaultBranch: string;
  author: { name: string; email: string };
  /** `AccountPanel`, server-rendered and handed through — see `Workspace`. */
  account: ReactNode;
}

/** What the read produced, or that it has not finished, or that there is none. */
type Opened =
  | { kind: "reading" }
  | { kind: "opened"; scene: CanvasScene; provenance: ReactNode; readOnly: boolean }
  | { kind: "missing" }
  | { kind: "unreachable" }
  | { kind: "unreadable"; text: string; reason: string };

export function RepositoryDesign({
  workspaceId,
  repositoryId,
  origin,
  designPath,
  design,
  defaultBranch,
  author,
  account,
}: RepositoryDesignProps) {
  const [opened, setOpened] = useState<Opened>({ kind: "reading" });
  const wanted = useSearchParams().get("branch");
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const mounted = { isCurrent: true };

    /*
     * **Omitting the query IS the default branch** — that is the rule, and it
     * is why the default arrives as a prop rather than being assumed to be
     * `main`. Consulting a remembered branch here would break it: the same URL
     * would open different designs for two people. The memory lives one step
     * earlier, on the LINKS into a design. Phase 38
     */
    const branch = wanted ?? defaultBranch;

    const open = async (): Promise<void> => {
      /*
       * Clone when this browser has never seen the repository, and do nothing
       * when it has. The migration of a pre-39.5 working copy is deliberately
       * NOT here: it needs somewhere to put uncommitted work, which is the
       * conflict dialog, which needs the board this function has not mounted
       * yet. `repository-binding.ts` does it once the store exists.
       */
      await ensureClone(workspaceId, repositoryId, origin, branch);

      const arrival = await ensureOnBranch(workspaceId, repositoryId, branch).catch(
        () => "missing" as const,
      );
      if (!mounted.isCurrent) return;

      if (arrival === "missing") {
        toast.add({
          title: `No branch ${branch}`,
          description: "Opened the default branch instead.",
        });
        // Only an address that named the branch has somewhere to go back to.
        // Replacing an address with itself ran this effect again (A84).
        if (wanted !== null) router.replace(pathname, { scroll: false });
      }
      if (arrival === "uncommitted") {
        toast.add({
          title: "Staying on this branch",
          description: `Uncommitted work here would be overwritten by ${branch}. Commit first.`,
        });
      }

      const on = arrival === "missing" ? defaultBranch : branch;
      const read = () =>
        Promise.all([
          readFile(workspaceId, repositoryId, designPath),
          readRemoteTrackingOid(workspaceId, repositoryId, on),
        ]);

      /*
       * A link to a design this clone has not seen yet: somebody pushed it
       * from elsewhere. One fetch, then look again, before saying it is not
       * here (A39).
       */
      const first = await read();
      const [text, remoteTrackingOid] =
        first[0] === undefined && (await pullBranch(workspaceId, repositoryId)) === "updated"
          ? await read()
          : first;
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
      await writeConvertedFile({ workspaceId, repositoryId, designPath }, parsed);
      if (!mounted.isCurrent) return;
      const scene: CanvasScene = {
        name: "design",
        design: {
          id: `${origin.gitProvider}:${origin.host}:${origin.projectPath}:${designPath}`,
          design: fromDesignDocument(parsed.document),
          workload: toWorkload(parsed.document),
          repository: {
            repositoryId,
            workspaceId,
            designPath,
            author,
            remote: {
              ...origin,
              branch: on,
              defaultBranch,
              // A branch only this browser has is not a bad address — it is a
              // branch nobody has pushed. The working copy is the only thing
              // that can tell those apart, so the name travels with it.
              ...(arrival === "missing" ? { unresolvedBranch: branch } : {}),
              headSha: remoteTrackingOid ?? "",
              text,
            },
          },
        },
      };

      // Recorded only once the design is genuinely open — a link that 404s or a
      // repository that will not clone should not enter the history as a place
      // somebody was.
      writeRecentDesign(workspaceId, repositoryId, design, Date.now());

      setOpened({
        kind: "opened",
        scene,
        provenance: (
          <ProvenanceNote
            provenance={{
              writtenBy: parsed.document.meta?.writtenBy,
              migratedFromSchemaVersion: parsed.migratedFromSchemaVersion,
            }}
          />
        ),
        // A branch the remote has never had cannot be committed against with a
        // parent, but it can be pushed — so read-only is for a repository that
        // could not be opened at all, not for a local-only branch.
        readOnly: false,
      });
    };

    void open().catch(() => {
      if (!mounted.isCurrent) return;
      // A clone that could not be made. There is nothing to draw, and inventing an empty design
      // would put a canvas in front of somebody that saves over nothing.
      setOpened({ kind: "unreachable" });
    });

    return () => {
      mounted.isCurrent = false;
    };
    // `design` alongside `designPath`, and not because they cannot disagree:
    // they are derived from each other, so today one never changes without the
    // other. Leaning on that would make the history this records depend on a
    // coupling nothing enforces — `writeRecentDesign` takes the name, so the name is
    // a dependency.
  }, [
    workspaceId,
    repositoryId,
    origin,
    design,
    designPath,
    defaultBranch,
    author,
    wanted,
    router,
    pathname,
  ]);

  if (opened.kind === "reading") return <BoardSkeleton label={design} />;

  if (opened.kind === "missing") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-base">
          {origin.projectPath} has no design called {design} on this branch.
        </p>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
          It may live on another branch, or the link may have outlived it.
        </p>
      </div>
    );
  }

  if (opened.kind === "unreadable") {
    const fileName = designPath.split("/").at(-1) ?? designPath;
    return (
      <div className="flex h-full items-center justify-center p-8">
        <UnreadableFile
          title={`${designPath} in ${origin.projectPath} could not be read.`}
          reason={opened.reason}
          fileName={fileName}
          text={opened.text}
        />
      </div>
    );
  }

  if (opened.kind === "unreachable") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-base">{origin.projectPath} could not be read.</p>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
          The repository could not be fetched.
        </p>
      </div>
    );
  }

  return (
    <Workspace
      scene={opened.scene}
      account={account}
      provenance={opened.provenance}
      readOnly={opened.readOnly}
    />
  );
}
