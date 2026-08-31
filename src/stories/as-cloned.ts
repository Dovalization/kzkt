import { writeRef } from "isomorphic-git";

import { repositoryDesignScene } from "@/stories/canvas/harness";
import { workspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import { recordOrigin } from "@/workspace/storage/remote";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

/**
 * A repository in the state a clone leaves it in, for a story to mount over.
 *
 * **Seeded rather than stubbed, and that is why there is no third entry in
 * `.storybook/stubs/`.** Opening a design clones, and a clone needs the proxy
 * route — which Storybook does not serve. The way out is not to intercept the
 * clone but to make it unnecessary: `openWorkingCopy` returns early when the
 * repository already has a commit, so a story that seeds one first exercises
 * exactly the path a returning visitor takes, with no module replaced.
 *
 * The one thing that has to be right is `refs/remotes/origin/<branch>`. It is
 * what a clone leaves behind and what every "is this pushed" question is
 * answered from, so a fixture without it would show every commit as unpushed.
 */
export const asCloned = async ({
  workspaceId,
  repositoryId,
  branch,
  designPath,
  text,
  projectPath,
}: {
  workspaceId: string;
  repositoryId: string;
  branch: string;
  /** Where the design file sits in the repository. */
  designPath: string;
  /** What that file holds. */
  text: string;
  projectPath: string;
}): Promise<string | undefined> => {
  await initRepository(workspaceId, repositoryId);
  await recordOrigin(workspaceId, repositoryId, {
    gitProvider: "github",
    host: "github.com",
    projectPath,
  });
  await writeFile(workspaceId, repositoryId, designPath, text);

  const oid = await commit(workspaceId, repositoryId, "Add checkout", {
    name: "Ada Lovelace",
    email: "ada@example.com",
  });

  await writeRef({
    fs: workspaceFilesystem(workspaceId),
    dir: `/${repositoryId}`,
    ref: `refs/remotes/origin/${branch}`,
    value: oid ?? "",
    force: true,
  });

  return oid;
};

/**
 * A Storybook loader that puts the scene's repository on disk first.
 *
 * **Every canvas story with a remote-backed scene needs one.** Mounting the
 * board opens a working copy, and opening one CLONES since Phase 39.5 — through
 * a proxy route Storybook does not serve. Without this the copy never opens, so
 * nothing is dirty, no branch is current, and a story waiting for either waits
 * forever.
 *
 * It is a loader rather than a decorator because it has to finish before the
 * board mounts, and decorators do not await.
 */
export const seededRepository = (workspaceId: string) => async () => {
  const scene = repositoryDesignScene(workspaceId);
  if (scene.name !== "design" || !scene.design.repository) return {};

  const { repositoryId, designPath, remote } = scene.design.repository;
  if (!remote) return {};

  const oid = await asCloned({
    workspaceId,
    repositoryId,
    branch: remote.branch,
    designPath,
    text: remote.text,
    projectPath: remote.projectPath,
  });
  return { oid };
};
