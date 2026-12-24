/**
 * LightningFS's own IndexedDB backend, which its package does not type. `loadSuperblock` is typed
 * as the package types its backend interface, `FS.IDB`: a new store answers `undefined`, and
 * LightningFS handles that.
 */
declare module "@isomorphic-git/lightning-fs/src/IdbBackend.js" {
  import type FS from "@isomorphic-git/lightning-fs";

  export default class IdbBackend {
    constructor(databaseName: string, storeName: string);
    /** Of `idb-keyval`, which its package types without the fields that `createFileStore` uses. */
    readonly _store: unknown;
    saveSuperblock(superblock: unknown): Promise<void>;
    loadSuperblock(): Promise<FS.SuperBlock>;
    readFile(inode: number | string): Promise<Uint8Array<ArrayBuffer> | undefined>;
    writeFile(inode: number | string, data: Uint8Array<ArrayBuffer>): Promise<void>;
    unlink(inode: number | string): Promise<void>;
    wipe(): Promise<void>;
    close(): Promise<void>;
  }
}
