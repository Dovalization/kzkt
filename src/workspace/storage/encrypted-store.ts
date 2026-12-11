import IdbBackend from "@isomorphic-git/lightning-fs/src/IdbBackend.js";

import { fromEncryptedFile, isEncryptedFile, toEncryptedFile } from "@/workspace/encrypted-file";

import type FS from "@isomorphic-git/lightning-fs";

/** Says that every file of the store is encrypted. Written once, after the migration. */
const SEALED_RECORD = "!kzkt-sealed";

/**
 * LightningFS's IndexedDB backend, with each file's content encrypted (ADR-047).
 *
 * The seam is the backend rather than the filesystem: LightningFS records a file's size in its
 * superblock from the content it was given, so `stat` and the git index see the content's size,
 * and the superblock (names, sizes, times) stays readable, as ADR-047 accepts. Its database and
 * store names are LightningFS's own defaults, so the files of a store written before it was
 * encrypted are the same files.
 *
 * A file that is not encrypted is still read until the store is sealed, so a store that the
 * migration has not finished still opens. After the seal, such a file is an error.
 */
export const createEncryptedStore = (
  storeName: string,
  readKey: () => Promise<CryptoKey>,
): FS.IDB & Pick<IdbBackend, "unlink"> => {
  const inner = new IdbBackend(storeName, `${storeName}_files`);
  const seal = { isKnown: false, isSealed: false };

  const isSealed = async (): Promise<boolean> => {
    if (!seal.isKnown) {
      seal.isSealed = (await inner.readFile(SEALED_RECORD)) !== undefined;
      seal.isKnown = true;
    }
    return seal.isSealed;
  };

  return {
    saveSuperblock: (superblock) => inner.saveSuperblock(superblock),
    loadSuperblock: () => inner.loadSuperblock(),
    readFile: async (inode) => {
      const stored = await inner.readFile(inode);
      if (stored === undefined) throw new Error(`File ${inode} has no content in this browser.`);
      if (isEncryptedFile(stored)) return await fromEncryptedFile(await readKey(), stored);
      if (await isSealed()) {
        throw new Error("A file in this account's local designs is not encrypted.");
      }
      return stored;
    },
    writeFile: async (inode, content) => {
      await inner.writeFile(inode, await toEncryptedFile(await readKey(), new Uint8Array(content)));
    },
    unlink: (inode: number) => inner.unlink(inode),
    wipe: () => inner.wipe(),
    close: () => inner.close(),
  };
};
