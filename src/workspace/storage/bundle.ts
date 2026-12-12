import { type RepositoryId, toRepositoryRoot } from "@/workspace/repository";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { loadGit } from "@/workspace/storage/working-tree";

/**
 * The way work leaves without a remote.
 *
 * **A real `git bundle`, not a JSON export**, and the difference is the point:
 * somebody clones it on their laptop with `git clone my-designs.bundle` and gets
 * the history, not a file they have to import into something. That is what makes
 * "no remote" a way to live rather than a waiting room, and it is the answer to
 * both risks Phase 32 names — a browser can evict storage, and
 * local work does not follow you to another machine.
 *
 * It is also the escape hatch, which is why its acceptance is the strict one:
 * the bundle has to clone with `git` ITSELF rather than with our own reader,
 * because the moment it matters is the moment everything else has not worked.
 */

/**
 * The v2 bundle header: a magic line, one line per ref, then a blank line.
 *
 * Spelled out here because it is six bytes of format and a dependency to avoid.
 * `git` reads the header, then expects the packfile to start immediately — no
 * padding, no length prefix — which is why the parts are concatenated rather
 * than joined.
 */
const BUNDLE_MAGIC = "# v2 git bundle\n";

/**
 * Every object a set of commits reaches: the commits, their trees, their blobs.
 *
 * `packObjects` takes oids and does not walk for them, so the walk is here. It
 * has to be exhaustive — a packfile missing one blob clones into a repository
 * that fails on checkout, which is the failure mode this whole feature exists
 * to not have.
 */
const findReachableOids = async (
  workspaceId: string,
  id: RepositoryId,
  from: readonly string[],
): Promise<string[]> => {
  const { TREE, walk } = await loadGit();
  const fs = getWorkspaceFilesystem(workspaceId);
  const dir = toRepositoryRoot(id);

  const perCommit = await Promise.all(
    from.map(async (oid) => {
      const entries = (await walk({
        fs,
        dir,
        trees: [TREE({ ref: oid })],
        // Trees as well as blobs: a tree object missing from the pack is the
        // same broken clone as a missing blob, and less obvious.
        map: async (_path, nodes) => {
          const [entry = null] = nodes ?? [];
          if (entry === null) return undefined;
          return await entry.oid();
        },
      }).catch(() => [])) as (string | undefined)[];

      return [oid, ...entries.filter((each) => each !== undefined)];
    }),
  );

  return [...new Set(perCommit.flat())];
};

/**
 * A bundle of every branch, ready to be written to disk and cloned.
 *
 * Every branch rather than the current one: this is somebody taking their work
 * with them, and leaving a branch behind because they were standing somewhere
 * else is the kind of loss that is only noticed later.
 *
 * `undefined` for a repository with no commits — there is nothing to bundle, and
 * `git` refuses an empty bundle rather than producing a useless one.
 */
export const buildBundle = async (
  workspaceId: string,
  id: RepositoryId,
): Promise<Uint8Array | undefined> => {
  const { listBranches, packObjects, resolveRef } = await loadGit();
  const fs = getWorkspaceFilesystem(workspaceId);
  const dir = toRepositoryRoot(id);

  const branches = await listBranches({ fs, dir });
  const refs = (
    await Promise.all(
      branches.map(async (name) => {
        const oid = await resolveRef({ fs, dir, ref: name }).catch(() => undefined);
        return oid === undefined ? undefined : { name: `refs/heads/${name}`, oid };
      }),
    )
  ).filter((each) => each !== undefined);
  if (refs.length === 0) return undefined;

  /*
   * **`HEAD` as well as the branches, or the clone lands nowhere.**
   *
   * A bundle carrying only `refs/heads/*` clones into a repository sitting on
   * git's OWN default branch name with no commits on it — "your current branch
   * 'master' does not have any commits yet" — because nothing in the bundle says
   * which ref to check out. Real `git bundle create` writes a HEAD line and so
   * does this. Found by the acceptance test cloning with git rather than reading
   * the bundle back with `isomorphic-git`, which is the entire reason that
   * acceptance is written the way it is.
   */
  const head = await resolveRef({ fs, dir, ref: "HEAD" }).catch(() => undefined);
  const withHead = head === undefined ? refs : [{ name: "HEAD", oid: head }, ...refs];

  // Every commit each ref reaches, not just the tip: a bundle carrying one
  // commit clones a repository with one commit in it.
  const { log } = await loadGit();
  const reachableCommits = await Promise.all(
    refs.map(async (ref) => {
      const entries = await log({ fs, dir, ref: ref.oid }).catch(() => []);
      return entries.map((each) => each.oid);
    }),
  );

  const oids = await findReachableOids(workspaceId, id, [...new Set(reachableCommits.flat())]);
  const packed = await packObjects({ fs, dir, oids, write: false });
  if (packed.packfile === undefined) return undefined;

  const header = `${BUNDLE_MAGIC}${withHead.map((ref) => `${ref.oid} ${ref.name}\n`).join("")}\n`;
  const headerBytes = new TextEncoder().encode(header);

  const bundle = new Uint8Array(headerBytes.length + packed.packfile.length);
  bundle.set(headerBytes, 0);
  bundle.set(packed.packfile, headerBytes.length);
  return bundle;
};
