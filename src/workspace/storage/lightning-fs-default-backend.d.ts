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
      _root: FS.SuperBlock;
      autoinc(): number;
      readdir(path: string): string[];
      stat(path: string): FileStat;
      lstat(path: string): FileStat;
      writeStat(path: string, size: number, options: { mode: number | undefined }): FileStat;
      unlink(path: string): void;
    };
    protected _idb: {
      readFile(inode: FileStat["ino"]): Promise<Uint8Array<ArrayBuffer> | undefined>;
      writeFile(inode: FileStat["ino"], data: Uint8Array<ArrayBuffer>): Promise<void>;
      /** Not of the package: `createFileStore` adds it. */
      writeIndex(index: FS.SuperBlock, unusedInodes: number[]): Promise<void>;
    };
    saveSuperblock: () => void;
    init(name: string, options: object): Promise<void>;
    activate(): Promise<void>;
    deactivate(): Promise<void>;
    flush(): Promise<void>;
    protected _saveSuperblock(): Promise<void>;
    writeFile(
      path: string,
      data: Uint8Array<ArrayBuffer> | string,
      options: WriteOptions,
    ): Promise<void>;
    unlink(path: string): Promise<void>;
    stat(path: string): FileStat | Promise<FileStat>;
  }
}
