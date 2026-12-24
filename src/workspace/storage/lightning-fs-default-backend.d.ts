/**
 * LightningFS's own backend, which its package does not type. Only what `DurableBackend` uses.
 * `_cache` is the index of the files, in memory, and `_idb` holds their content by inode.
 */
declare module "@isomorphic-git/lightning-fs/src/DefaultBackend.js" {
  import type FS from "@isomorphic-git/lightning-fs";

  export type FileStat = FS.Stats;

  export interface WriteOptions {
    mode?: number;
    encoding?: "utf8";
  }

  export default class DefaultBackend {
    protected _cache: {
      activated: boolean;
      stat(path: string): FileStat;
      lstat(path: string): FileStat;
      unlink(path: string): void;
    };
    protected _idb: {
      readFile(inode: FileStat["ino"]): Promise<Uint8Array<ArrayBuffer> | undefined>;
      unlink(inode: FileStat["ino"]): Promise<void>;
    };
    saveSuperblock: () => void;
    activate(): Promise<void>;
    deactivate(): Promise<void>;
    flush(): Promise<void>;
    protected _saveSuperblock(): Promise<void>;
    writeFile(path: string, data: Uint8Array | string, options: WriteOptions): Promise<void>;
    unlink(path: string): Promise<void>;
    stat(path: string): FileStat | Promise<FileStat>;
  }
}
