import DefaultBackend, {
  type FileStat,
  type WriteOptions,
} from "@isomorphic-git/lightning-fs/src/DefaultBackend.js";

import { markUnsavedWork } from "@/shared/infra/unload-warning";
import { MissingContentError } from "@/workspace/storage/encrypted-backend";
import { hasGitObjectName } from "@/workspace/storage/git-object";

const LOOSE_OBJECT = /\/\.git\/objects\/([0-9a-f]{2})\/([0-9a-f]{38})$/;

/** The delay of LightningFS between a change and the save of the index. */
const SAVE_DELAY_MS = 500;

/** How long after a save of the index that failed the next try is. */
const RETRY_DELAY_MS = 2000;

const toMissingError = (path: string): Error =>
  Object.assign(new Error(`${path} has no content.`), { code: "ENOENT" });

const toFolderError = (path: string): Error =>
  Object.assign(new Error(`${path} is a folder.`), { code: "EISDIR" });

const toFolder = (path: string): string => path.slice(0, path.lastIndexOf("/")) || "/";

/**
 * LightningFS over IndexedDB, for a browser that can refuse a write (ADR-057).
 *
 * LightningFS keeps the index of the files in memory, and the content of each file in the database.
 * The rule here is that no index, in memory or on disk, names content that is not there. So each
 * write puts its content in a new place and names it when it has arrived, and content that no name
 * uses goes with the save of the index that forgets it.
 */
export class DurableBackend extends DefaultBackend {
  /**
   * The last inode given since the files were opened. An inode is not given twice in that time,
   * because the index on disk can still name the content that it had.
   */
  private lastInode: number | undefined;
  /** Content that no name in memory uses, and that the index on disk can still name. */
  private readonly unusedInodes = new Set<number>();
  private pendingSave: ReturnType<typeof setTimeout> | undefined;
  /** Nobody uses the files, and they and their lock are held because the index is not saved. */
  private isHeldUnsaved = false;
  private release: Promise<void> | undefined;
  /** Held from a save that the browser refused until one works. */
  private releaseWarning: (() => void) | undefined;

  /**
   * The save that LightningFS asks for after each change. Nobody waits for it, so a failure has
   * nobody to go to: it is tried again, and the next write says it.
   */
  override saveSuperblock = (): void => {
    this.saveLater(SAVE_DELAY_MS);
  };

  override async init(name: string, options: object): Promise<void> {
    await super.init(name, options);
    const readHighest = this._cache.autoinc.bind(this._cache);
    this._cache.autoinc = () => {
      this.lastInode = this.lastInode === undefined ? readHighest() : this.lastInode + 1;
      return this.lastInode;
    };
  }

  override async activate(): Promise<void> {
    await this.release;
    this.isHeldUnsaved = false;
    if (!this._cache.activated) {
      // Another tab can have given these inodes to files of its own since this one let go.
      this.unusedInodes.clear();
      this.lastInode = undefined;
    }
    await super.activate();
  }

  /**
   * LightningFS calls this when nobody has used the files for a moment, to save the index and let go
   * of them. Where the save fails, the index in memory is the only one that is right. It stays with
   * its lock, so that no other tab builds on the old one, until a save works.
   */
  override async deactivate(): Promise<void> {
    try {
      await super.deactivate();
    } catch (error) {
      console.error(error);
      // The index is saved, or was never read, and the database did not close. Nothing is held.
      if (!this._cache.activated) return;
      this.isHeldUnsaved = true;
      this.saveLater(RETRY_DELAY_MS);
    }
  }

  override async writeFile(
    path: string,
    data: Uint8Array<ArrayBuffer> | string,
    { mode }: WriteOptions,
  ): Promise<void> {
    // Throws for a folder that is not there, before the content takes space.
    this._cache.readdir(toFolder(path));
    const replaced = this.findFileInode(path);
    const content = typeof data === "string" ? new TextEncoder().encode(data) : data;
    const inode = this._cache.autoinc();
    await this._idb.writeFile(inode, content);

    // A file that was deleted while its new content was on its way stays deleted.
    const current = this.findFileInode(path);
    if (replaced !== undefined && current === undefined) {
      this.unusedInodes.add(inode);
      return;
    }
    try {
      this._cache.writeStat(path, content.byteLength, { mode }).ino = inode;
    } catch (error) {
      this.unusedInodes.add(inode);
      throw error;
    }
    if (current !== undefined) this.unusedInodes.add(current);
  }

  override async unlink(path: string): Promise<void> {
    if (this._cache.lstat(path).type === "dir") throw toFolderError(path);
    const inode = this.findFileInode(path);
    this._cache.unlink(path);
    if (inode !== undefined) this.unusedInodes.add(inode);
  }

  /** Each save of the index comes through here: a flush, the delayed one, and the one of a release. */
  protected override async _saveSuperblock(): Promise<void> {
    if (!this._cache.activated) return;

    // Read before the save, because what a name leaves while it runs is still in it.
    const unusedInodes = [...this.unusedInodes];
    try {
      await this._idb.writeIndex(this._cache._root, unusedInodes);
    } catch (error) {
      this.releaseWarning ??= markUnsavedWork();
      throw error;
    }
    this.releaseWarning?.();
    this.releaseWarning = undefined;
    for (const inode of unusedInodes) this.unusedInodes.delete(inode);
  }

  /**
   * An object of git is there only where its content fits its name, so git writes one that was lost
   * again. It changes nothing here, and an object that cannot be read now, such as one of a store
   * with an earlier key, counts as there.
   */
  override async stat(path: string): Promise<FileStat> {
    const found = this._cache.stat(path);
    const [, folder, rest] = LOOSE_OBJECT.exec(path) ?? [];
    if (folder === undefined || rest === undefined) return found;

    const isPresent = await this._idb.readFile(found.ino).then(
      (content) => content !== undefined && hasGitObjectName(content, folder + rest),
      (error: unknown) => !(error instanceof MissingContentError),
    );
    if (isPresent) return found;
    throw toMissingError(path);
  }

  /** One save waits at a time. While the disk refuses it, the next one is set. */
  private saveLater(delayMs: number): void {
    clearTimeout(this.pendingSave);
    this.pendingSave = setTimeout(() => {
      // Held files are let go as well, so another tab does not wait for the next use here.
      if (this.isHeldUnsaved) this.release = this.deactivate();
      else this.flush().catch(() => this.saveLater(RETRY_DELAY_MS));
    }, delayMs);
  }

  /** The inode of a file by its own name: a link is not followed, so its target keeps its content. */
  private findFileInode(path: string): number | undefined {
    try {
      const { type, ino } = this._cache.lstat(path);
      return type === "file" ? ino : undefined;
    } catch {
      return undefined;
    }
  }
}
