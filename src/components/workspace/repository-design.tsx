"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { tryParseDesignText } from "kzkt/design/format/text";

import { sceneHref } from "@/app/scenes";
import { Canvas } from "@/components/canvas/canvas";
import { COMMIT_ACTION } from "@/components/canvas/git-panel-request";
import { readErrorFacts, readRepository } from "@/components/canvas/repository-origin";
import { ProvenanceNote } from "@/components/git-provider/provenance-note";
import { PageLink } from "@/components/ui/page-message";
import { BoardSkeleton } from "@/components/ui/skeletons";
import { toast, toNamedMessage } from "@/components/ui/toast";
import {
  DesignMessage,
  DesignNotOpened,
  UnreadableDesign,
} from "@/components/workspace/design-message";
import { OneTab } from "@/components/workspace/one-tab";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { toRepositoryId } from "@/workspace/repository";
import { toDesignLockName } from "@/workspace/storage/design-turn";
import { writeRecentDesign } from "@/workspace/storage/recent";
import { ensureOnBranch, readRemoteTrackingOid } from "@/workspace/storage/refs";
import { readFile } from "@/workspace/storage/working-tree";
import { ensureClone, findCloneId, pullBranch } from "@/workspace/storage/workspace";

import type { CanvasScene } from "@/app/scenes";
import type { AppError } from "@/shared/errors/app-error";
import type { Repository } from "@/workspace/repository";
import type { ReactNode } from "react";

interface RepositoryDesignProps {
  workspaceId: string;
  origin: Repository;
  /** The design's path in the repository, with its extension. */
  designPath: string;
  design: string;
  defaultBranch: string;
  author: { name: string; email: string };
  /** `AccountPanel`, server-rendered and handed through — see `Canvas`. */
  account: ReactNode;
}

/** What the read produced, or that it has not finished, or that there is none. */
type Opened =
  | { kind: "reading" }
  | { kind: "opened"; scene: CanvasScene; provenance: ReactNode }
  | { kind: "missing"; branch: string }
  | { kind: "failed"; error: AppError }
  | { kind: "unreadable"; text: string; reason: string };

export function RepositoryDesign(props: RepositoryDesignProps) {
  const { workspaceId, origin, designPath, design } = props;
  // By the address, which is known at once and is one for each repository, in whatever folder it is.
  const repositoryId = toRepositoryId(origin);
  const lockName = toDesignLockName({ workspaceId, repositoryId, designPath });
  return (
    <OneTab thing="design" lockName={lockName} label={design}>
      <RepositoryDesignInTurn {...props} />
    </OneTab>
  );
}

function RepositoryDesignInTurn({
  workspaceId,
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
  const [attemptCount, setAttemptCount] = useState(0);
  const handleRetry = () => {
    setOpened({ kind: "reading" });
    setAttemptCount(attemptCount + 1);
  };

  useEffect(() => {
    const mounted = { isCurrent: true };

    const branch = wanted ?? defaultBranch;

    const open = async (): Promise<void> => {
      /*
       * Clone when this browser has never seen the repository, and do nothing
       * when it has. The migration of a pre-39.5 working copy is deliberately
       * NOT here: it needs somewhere to put uncommitted work, which is the
       * conflict dialog, which needs the board this function has not mounted
       * yet. `repository-binding.ts` does it once the store exists.
       */
      const repositoryId = await findCloneId(workspaceId, origin);
      await ensureClone(workspaceId, repositoryId, origin, branch);

      const arrival = await ensureOnBranch(workspaceId, repositoryId, branch).catch(
        () => "missing" as const,
      );
      if (!mounted.isCurrent) return;

      if (arrival === "missing") {
        toast.add({
          ...toNamedMessage({
            action: "Could not find",
            name: branch,
            thing: "the branch",
            sentence: "Opened the default branch instead.",
          }),
          type: "warning",
        });
        // Only an address that named the branch has somewhere to go back to.
        // Replacing an address with itself ran this effect again (A84).
        if (wanted !== null) router.replace(pathname, { scroll: false });
      }
      if (arrival === "uncommitted") {
        toast.add({
          title: "Staying on this branch",
          description: "A switch would lose your changes.",
          type: "warning",
          actionProps: COMMIT_ACTION,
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
        setOpened({ kind: "missing", branch: on });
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
      });
    };

    // There is nothing to draw, and an empty design would be a canvas that saves over nothing.
    void open().catch((error: unknown) => {
      if (!mounted.isCurrent) return;
      setOpened({
        kind: "failed",
        error: readCaughtError(error, readErrorFacts(origin, defaultBranch)),
      });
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
    origin,
    design,
    designPath,
    defaultBranch,
    author,
    wanted,
    router,
    pathname,
    attemptCount,
  ]);

  if (opened.kind === "reading") return <BoardSkeleton label={design} />;

  const repository = readRepository(origin);
  const repositoryHref = sceneHref.repository(origin.host, origin.projectPath);

  if (opened.kind === "missing") {
    const openRepository = (
      <PageLink href={repositoryHref} isMain>
        Open repository
      </PageLink>
    );
    return (
      <DesignMessage title="Design not found" fault="missing" action={openRepository}>
        <p>
          <b>{design}</b> is not in <b>{origin.projectPath}</b> on {opened.branch}.
        </p>
        <p>It may have a new name, or be on another branch.</p>
      </DesignMessage>
    );
  }

  if (opened.kind === "unreadable") {
    const fileName = designPath.split("/").at(-1) ?? designPath;
    return (
      <UnreadableDesign
        name={`${designPath} in ${origin.projectPath}`}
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
        repository={repository}
        designsHref={repositoryHref}
        onRetry={handleRetry}
      />
    );
  }

  return <Canvas scene={opened.scene} account={account} provenance={opened.provenance} />;
}
