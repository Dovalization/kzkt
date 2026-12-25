import IdbBackend from "@isomorphic-git/lightning-fs/src/IdbBackend.js";

import type FS from "@isomorphic-git/lightning-fs";

/** The part of its database library that opens the database, keeps the result and uses it. */
interface KeptDatabase {
  _dbp: Promise<IDBDatabase> | undefined;
  _init: () => void;
  _withIDBStore: (
    mode: IDBTransactionMode,
    work: (records: IDBObjectStore) => void,
  ) => Promise<void>;
}

/** The record of LightningFS that holds the index of the files. */
const INDEX_RECORD = "!root";

export interface FileStore extends IdbBackend {
  /** Saves the index and deletes the content that it no longer names, both or neither. */
  writeIndex: (index: FS.SuperBlock, unusedInodes: number[]) => Promise<void>;
}

/**
 * The content of the files of one store, by inode.
 *
 * The library keeps the promise of an open database, also when the browser refused to open it or
 * closed it later, and each later call then fails. Here such a promise goes, and the next call opens
 * the database again.
 */
export const createFileStore = (storeName: string): FileStore => {
  const files = new IdbBackend(storeName, `${storeName}_files`);
  const store = files._store as KeptDatabase;
  const open = store._init.bind(store);
  const watched = new WeakSet<Promise<IDBDatabase>>();

  store._init = () => {
    open();
    const opening = store._dbp;
    if (opening === undefined || watched.has(opening)) return;

    watched.add(opening);
    const forget = () => {
      if (store._dbp === opening) store._dbp = undefined;
    };
    opening.then((database) => {
      database.onclose = forget;
    }, forget);
  };
  // The library opened it already, before this could watch.
  store._init();

  const writeIndex: FileStore["writeIndex"] = (index, unusedInodes) =>
    store._withIDBStore("readwrite", (records) => {
      records.put(index, INDEX_RECORD);
      for (const inode of unusedInodes) records.delete(inode);
    });
  return Object.assign(files, { writeIndex });
};
