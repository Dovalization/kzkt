import DefaultBackend, {
  type FileStat,
  type WriteOptions,
} from "@isomorphic-git/lightning-fs/src/DefaultBackend.js";

import { MissingContentError } from "@/workspace/storage/encrypted-backend";
import { hasGitObjectName } from "@/workspace/storage/git-object";

const LOOSE_OBJECT = /\/\.git\/objects\/([0-9a-f]{2})\/([0-9a-f]{38})$/;

/** The delay of LightningFS between a change and the save of the index. */
const SAVE_DELAY_MS = 500;

/** How long after a save of the index that failed the next try is. */
const RETRY_DELAY_MS = 2000;

const toMissingError = (path: string): Error =>
  Object.assign(new Error(`${path} has no content.`), { code: "ENOENT" });

/**
 * LightningFS over IndexedDB, for a browser that can refuse a write (ADR-057).
 *
 * LightningFS keeps the index of the files in memory, and the content of each file in the database.
 * The rule here is that the index on disk never names a file whose content is not there: content
 * comes before the index, a ref after it, and a delete takes the content last.
 */
export class DurableBackend extends DefaultBackend {
  /** The new files so far, and how many of them the index on disk has for certain. */
  private newFileCount = 0;
  private savedFileCount = 0;
  /** Files that left the index, whose content waits for the index on disk to forget them. */
  private readonly removedInodes = new Set<FileStat["ino"]>();
  private pendingSave: ReturnType<typeof setTimeout> | undefined;
  /** Nobody uses the files, and they and their lock are held because the index is not saved. */
  private isHeldUnsaved = false;
  private release: Promise<void> | undefined;

  /**
   * The save that LightningFS asks for after each change. Nobody waits for it, so a failure has
   * nobody to go to: it is tried again, and the next write says it.
   */
  override saveSuperblock = (): void => {
    this.saveLater(SAVE_DELAY_MS);
  };

  override async activate(): Promise<void> {
    await this.release;
    this.isHeldUnsaved = false;
    // Another tab can have given these inodes to files of its own since this one let go.
    if (!this._cache.activated) this.removedInodes.clear();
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
      this.isHeldUnsaved = true;
      this.saveLater(RETRY_DELAY_MS);
    }
  }

  override async writeFile(
    path: string,
    data: Uint8Array | string,
    options: WriteOptions,
  ): Promise<void> {
    if (this.isInIndex(path)) {
      // What this file is about to name has to be on disk before it names it.
      if (this.savedFileCount < this.newFileCount) await this.flush();
      await super.writeFile(path, data, options);
      return;
    }

    // A new file can get the inode of a removed one, which the index on disk still names.
    if (this.removedInodes.size > 0) await this.flush();
    this.newFileCount += 1;
    try {
      await super.writeFile(path, data, options);
    } catch (error) {
      if (this.isInIndex(path)) this._cache.unlink(path);
      throw error;
    }
  }

  override async unlink(path: string): Promise<void> {
    const { type, ino } = this._cache.lstat(path);
    this._cache.unlink(path);
    if (type === "file") this.removedInodes.add(ino);
  }

  /** Each save of the index comes through here: a flush, the delayed one, and the one of a release. */
  protected override async _saveSuperblock(): Promise<void> {
    // Read before the save, because what comes while it runs is not in it.
    const { newFileCount } = this;
    const removedInodes = [...this.removedInodes];
    await super._saveSuperblock();
    this.savedFileCount = Math.max(this.savedFileCount, newFileCount);
    await Promise.all(
      removedInodes.map(async (ino) => {
        // Content that stays costs space and nothing else: no file names it.
        await this._idb.unlink(ino).catch(() => undefined);
        this.removedInodes.delete(ino);
      }),
    );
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

  private isInIndex(path: string): boolean {
    try {
      this._cache.stat(path);
      return true;
    } catch {
      return false;
    }
  }
}
