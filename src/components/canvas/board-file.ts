import { readFile, writeFile } from "@/workspace/storage/working-tree";

import { assertReadableVersion, buildDesignFile, parseDesignFile } from "./design-file";

import type { DesignFile } from "./design-file";
import type { UnwrittenEdits } from "./unwritten-edits";
import type { RepositoryHome } from "@/app/scenes";
import type { DesignStore } from "@/design/store";
import type { FileSlip } from "kzkt/design/format/slips";

export interface BoardFile {
  /** Reads the file, which counts as the one that the board has from here on. */
  read: () => Promise<string | undefined>;
  /** Puts the file on the board, after work that wrote over it. `toBoard` can change it on the way. */
  load: (toBoard?: (file: NonNullable<DesignFile>) => NonNullable<DesignFile>) => Promise<void>;
  /** Puts the file on the board only where something else changed it since the last look. */
  loadNewer: () => Promise<void>;
  write: () => Promise<void>;
  /** For an edit that is only on the board, also after a write that failed. */
  writeUnwritten: () => Promise<void>;
}

interface BoardFileOptions {
  unwritten: UnwrittenEdits;
  readBranch: () => string;
  /** Called with the lines that nothing reads, of each file that goes on the board. */
  onSlips: (slips: readonly FileSlip[]) => void;
}

/** The file of the design on the board, as one binding reads and writes it. */
export const createBoardFile = (
  store: DesignStore,
  { workspaceId, repositoryId, designPath }: RepositoryHome,
  { unwritten, readBranch, onSlips }: BoardFileOptions,
): BoardFile => {
  /** The text as this binding last read or wrote it. */
  const known = { text: undefined as string | undefined };

  const read = async (): Promise<string | undefined> => {
    known.text = await readFile(workspaceId, repositoryId, designPath);
    return known.text;
  };

  const load: BoardFile["load"] = async (toBoard = (file) => file) => {
    const file = parseDesignFile(await read());
    if (file === undefined) return;
    onSlips(file.slips);
    unwritten.load(toBoard(file));
  };

  /**
   * A tab with another design of this repository can switch the branch, or sync, and both change this
   * file too. The edits that are not written yet go on top of it.
   */
  const loadNewer = async (): Promise<void> => {
    const text = await readFile(workspaceId, repositoryId, designPath);
    if (text === known.text) return;
    assertReadableVersion(text, readBranch());
    known.text = text;
    const { design, workload } = store.getState();
    const file = parseDesignFile(text);
    if (file === undefined || text === buildDesignFile(design, workload)) return;
    onSlips(file.slips);
    unwritten.load(file);
  };

  const write = async (): Promise<void> => {
    await loadNewer();
    const { text, markWritten } = unwritten.buildWrite();
    await writeFile(workspaceId, repositoryId, designPath, text);
    known.text = text;
    markWritten();
    // A slow write ends after the board went on, and the disk then has the older text.
    if (unwritten.hasAny()) await write();
  };

  return {
    read,
    load,
    loadNewer,
    write,
    writeUnwritten: async () => {
      if (unwritten.hasAny()) await write();
    },
  };
};
