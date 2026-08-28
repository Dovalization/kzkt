import { writeRef } from "isomorphic-git";

import { workspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import { recordOrigin } from "@/workspace/storage/working-copy";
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
export const asCloned = async (
  workspaceId: string,
  id: string,
  branch: string,
  designPath: string,
  text: string,
  projectPath: string,
): Promise<string | undefined> => {
  await initRepository(workspaceId, id);
  await recordOrigin(workspaceId, id, { gitProvider: "github", host: "github.com", projectPath });
  await writeFile(workspaceId, id, designPath, text);

  const oid = await commit(workspaceId, id, "Add checkout", {
    name: "Ada Lovelace",
    email: "ada@example.com",
  });

  await writeRef({
    fs: workspaceFilesystem(workspaceId),
    dir: `/${id}`,
    ref: `refs/remotes/origin/${branch}`,
    value: oid ?? "",
    force: true,
  });

  return oid;
};
