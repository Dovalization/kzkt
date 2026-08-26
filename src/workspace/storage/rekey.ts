import "client-only";

import FS from "@isomorphic-git/lightning-fs";

/**
 * Moving what a browser holds from one account id to another, once.
 *
 * **This exists because a script could not do it.** Phase 36 changes what
 * `session.user.id` means — the Prisma adapter's uuid becomes the Git
 * provider's account id — and both browser stores are named after it, so
 * without this every workspace would be looking under a name nothing wrote. A
 * workspace holds designs with no remote by definition, which is why they are
 * copied rather than abandoned; and a Node script cannot reach IndexedDB, which
 * Phase 34 established when it ruled out a browser repository as a migration
 * target. So the migration runs here. `docs/MILESTONE-36.md`
 *
 * **It is written to be deleted.** The only thing that can call it is a session
 * carrying `legacyUserId`, which `auth.ts` sets only when the two ids differ —
 * so it stops having callers the moment everybody has signed in fresh, and this
 * module goes with `legacyUserId` when it does.
 */

/**
 * The stores this browser keys by account, and there are exactly two.
 *
 * Named here rather than derived, because the copier has to know every store
 * that exists — a third one added without a line here would be silently left
 * behind, and silently is how a workspace goes missing.
 */
const STORE_PREFIXES = ["kzkt-workspace", "kzkt-attempts"] as const;

/** Every file under a LightningFS, path and bytes, depth first. */
const readTree = async (fs: FS, path: string): Promise<{ path: string; data: Uint8Array }[]> => {
  const names = await fs.promises.readdir(path).catch(() => undefined);

  // `readdir` refusing means this is a file rather than a directory, which is
  // the only other thing it can be.
  if (names === undefined) {
    const data = await fs.promises.readFile(path).catch(() => undefined);
    return data === undefined || typeof data === "string" ? [] : [{ path, data }];
  }

  const nested = await Promise.all(
    names.map(async (name) => await readTree(fs, path === "/" ? `/${name}` : `${path}/${name}`)),
  );
  return nested.flat();
};

/** Write one file, making the directories above it, the way `writeFile` does. */
const writeAt = async (fs: FS, path: string, data: Uint8Array): Promise<void> => {
  const segments = path.split("/").slice(1, -1);
  await segments.reduce(async (made, segment) => {
    const parent = await made;
    const directory = `${parent}/${segment}`;
    await fs.promises.mkdir(directory).catch(() => undefined);
    return directory;
  }, Promise.resolve(""));

  await fs.promises.writeFile(path, data);
};

/**
 * Copy one store across, and say whether there was anything in it.
 *
 * **Skips a destination that already holds something**, which is what makes
 * this safe to call on every load: a second run must not write over a workspace
 * somebody has since used. The source is left alone — deleting it is
 * `IndexedDB.deleteDatabase`'s job and a failed copy should not be followed by
 * a delete.
 */
const copyStore = async (prefix: string, from: string, to: string): Promise<boolean> => {
  const source = new FS(`${prefix}-${from}`);
  const files = await readTree(source, "/");
  if (files.length === 0) return false;

  const destination = new FS(`${prefix}-${to}`);
  const already = await readTree(destination, "/");
  if (already.length > 0) return false;

  await files.reduce(async (written, file) => {
    await written;
    return await writeAt(destination, file.path, file.data);
  }, Promise.resolve());

  // Only once everything landed. A half-copied store that reported success
  // would be worse than one that had not started.
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(`${prefix}-${from}`);
    request.onsuccess = () => {
      resolve();
    };
    request.onerror = () => {
      resolve();
    };
    request.onblocked = () => {
      resolve();
    };
  });

  return true;
};

/**
 * Move both stores from the old id to the new one.
 *
 * `true` when anything actually moved, so a caller can refresh the page it is
 * on — every surface that reads a workspace read it under the wrong name a
 * moment ago.
 */
export const rekeyStores = async (from: string, to: string): Promise<boolean> => {
  /*
   * **Defensive rather than behavioural, and the difference is worth stating.**
   * Without this, `copyStore` would find a non-empty destination — the same
   * store — and refuse anyway, so the answer does not change. What it prevents
   * is `new FS(name)` twice over one name, which `filesystem.ts` records as two
   * caches of one disk: visible to each other eventually and not predictably.
   *
   * A mutation removing it therefore survives the suite, and that is correct:
   * there is no behaviour here to pin, only a hazard to not create.
   */
  if (from === to) return false;

  const moved = await Promise.all(
    STORE_PREFIXES.map(async (prefix) => await copyStore(prefix, from, to)),
  );
  return moved.some(Boolean);
};
