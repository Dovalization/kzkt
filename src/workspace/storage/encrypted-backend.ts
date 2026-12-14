import IdbBackend from "@isomorphic-git/lightning-fs/src/IdbBackend.js";

import {
  fromEncryptedFile,
  isEncryptedFile,
  toEncryptedFile,
  WrongKeyError,
} from "@/workspace/encrypted-file";

import type FS from "@isomorphic-git/lightning-fs";

/** Says that every file of the store is encrypted. Written once, after the migration. */
const SEAL_RECORD = "!kzkt-sealed";

/** What the seal records: whether a copy was downloaded before the store was encrypted. */
export type SealBackup = "downloaded" | "nothing-to-copy";

export type StoredKind = "encrypted" | "plain";

export interface EncryptedBackend extends FS.IDB, Pick<IdbBackend, "unlink"> {
  /** What a file's bytes are on disk, read past the decryption. */
  readStoredKind: (inode: number) => Promise<StoredKind>;
  /**
   * Encrypts a plain file where it is. False when another write changed it first, and true when
   * there is nothing left to encrypt.
   */
  writeEncryptedInPlace: (inode: number) => Promise<boolean>;
  isSealed: () => Promise<boolean>;
  /**
   * Whether the key this tab holds opens the seal record, the one file that every sealed store
   * has. False means the store was sealed with another key. Git cannot say this: it turns every
   * read error into "Could not find HEAD".
   */
  canReadSeal: () => Promise<boolean>;
  writeSeal: (backup: SealBackup) => Promise<void>;
}

/** `ArrayBuffer.isView` rather than `instanceof`, which fails for an array from another realm. */
const isSameBytes = (left: unknown, right: Uint8Array): boolean => {
  if (!ArrayBuffer.isView(left) || left.byteLength !== right.length) return false;
  const leftBytes = new Uint8Array(left.buffer, left.byteOffset, left.byteLength);
  return leftBytes.every((byte, index) => byte === right[index]);
};

/**
 * Puts `replacement` where `expected` still is, in one IndexedDB transaction, so a write from
 * another tab between the read and this one is kept rather than overwritten.
 */
const writeIfUnchanged = (
  storeName: string,
  inode: number,
  expected: Uint8Array,
  replacement: Uint8Array,
): Promise<boolean> =>
  new Promise((resolve, reject) => {
    const filesStore = `${storeName}_files`;
    const opening = indexedDB.open(storeName);
    // An upgrade would make an empty database where the store must already exist.
    opening.onupgradeneeded = () => {
      opening.transaction?.abort();
    };
    opening.onerror = () => {
      reject(new Error(`Could not open ${storeName} to encrypt a file.`));
    };
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction(filesStore, "readwrite");
      const files = transaction.objectStore(filesStore);
      const outcome = { isReplaced: false };
      const reading = files.get(inode);
      reading.onsuccess = () => {
        if (!isSameBytes(reading.result, expected)) return;
        files.put(replacement, inode);
        outcome.isReplaced = true;
      };
      transaction.oncomplete = () => {
        database.close();
        resolve(outcome.isReplaced);
      };
      transaction.onerror = () => {
        database.close();
        reject(new Error(`Could not encrypt a file in ${storeName}.`));
      };
    };
  });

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
export const createEncryptedBackend = (
  storeName: string,
  readKey: () => Promise<CryptoKey>,
): EncryptedBackend => {
  const inner = new IdbBackend(storeName, `${storeName}_files`);
  const seal = { isKnown: false, isSealed: false };

  const isSealed = async (): Promise<boolean> => {
    if (!seal.isKnown) {
      seal.isSealed = (await inner.readFile(SEAL_RECORD)) !== undefined;
      seal.isKnown = true;
    }
    return seal.isSealed;
  };

  const readStored = async (inode: number): Promise<Uint8Array<ArrayBuffer>> => {
    const stored = await inner.readFile(inode);
    if (stored === undefined) throw new Error(`File ${inode} has no content in this browser.`);
    return stored;
  };

  return {
    saveSuperblock: (superblock) => inner.saveSuperblock(superblock),
    loadSuperblock: () => inner.loadSuperblock(),
    readFile: async (inode) => {
      const stored = await readStored(inode);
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
    readStoredKind: async (inode) =>
      isEncryptedFile(await readStored(inode)) ? "encrypted" : "plain",
    writeEncryptedInPlace: async (inode) => {
      const stored = await inner.readFile(inode);
      if (stored === undefined || isEncryptedFile(stored)) return true;
      const encrypted = await toEncryptedFile(await readKey(), stored);
      return await writeIfUnchanged(storeName, inode, stored, encrypted);
    },
    isSealed,
    canReadSeal: async () => {
      const stored = await inner.readFile(SEAL_RECORD);
      if (stored === undefined) return true;
      return await fromEncryptedFile(await readKey(), stored).then(
        () => true,
        (error: unknown) => !(error instanceof WrongKeyError),
      );
    },
    writeSeal: async (backup) => {
      const record = new TextEncoder().encode(
        JSON.stringify({ backup, at: new Date().toISOString() }),
      );
      await inner.writeFile(SEAL_RECORD, await toEncryptedFile(await readKey(), record));
      seal.isSealed = true;
      seal.isKnown = true;
    },
  };
};
