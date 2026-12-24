import { writeRef } from "isomorphic-git";

import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import { writeOrigin } from "@/workspace/storage/remote";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

/**
 * A repository in the state a clone leaves it in.
 *
 * **Built rather than cloned, and the tests are honest about which.** A real
 * clone needs a server, and `remote.ts` is the one module in this context that
 * touches the wire — so what the suite fixes is the STATE a clone produces, not
 * the fetch that produces it: a history, a working tree, and
 * `refs/remotes/origin/<branch>` naming a commit both sides have.
 *
 * That ref is the whole difference from an ordinary local repository. Every
 * question the workspace asks about a remote — what is unpushed, whether the
 * branch moved, whether this copy is behind — is answered from it, so a fixture
 * that sets it is a fixture that behaves like a clone for every one of them.
 *
 * **It replaces `ensureClone(…, REMOTE)` as the suite's seed**, which used
 * to be both the fixture and one of the things under test. That worked while
 * opening MEANT writing a snapshot commit; opening means cloning now, so a test
 * that called it would be asserting against the network.
 */

const AUTHOR = { name: "Test", email: "test@example.com" };

export const ORIGIN = {
  gitProvider: "github",
  host: "github.com",
  projectPath: "acme/designs",
};

export const asCloned = async (
  workspaceId: string,
  id: string,
  branch: string,
  files: readonly { path: string; text: string }[],
  origin = ORIGIN,
): Promise<string> => {
  await initRepository(workspaceId, id);
  await writeOrigin(workspaceId, id, origin);

  await files.reduce(async (written, file) => {
    await written;
    return await writeFile(workspaceId, id, file.path, file.text);
  }, Promise.resolve());

  const oid = await commit(workspaceId, id, `Add ${files.length} file(s)`, AUTHOR);
  if (oid === undefined) throw new Error("the fixture committed nothing");

  await writeRef({
    fs: getWorkspaceFilesystem(workspaceId),
    dir: `/${id}`,
    ref: `refs/remotes/origin/${branch}`,
    value: oid,
    force: true,
  });

  return oid;
};
