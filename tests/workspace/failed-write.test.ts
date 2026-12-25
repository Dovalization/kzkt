import "fake-indexeddb/auto";

import FS from "@isomorphic-git/lightning-fs";
import * as git from "isomorphic-git";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WrongKeyError } from "@/workspace/encrypted-file";
import { createEncryptedBackend } from "@/workspace/storage/encrypted-backend";
import { getWorkspaceDatabaseName, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { hasGitObjectName } from "@/workspace/storage/git-object";
import { commit } from "@/workspace/storage/history";
import { checkoutBranch, createBranch } from "@/workspace/storage/refs";
import { initRepository, readFile, removeFile, writeFile } from "@/workspace/storage/working-tree";
import { readWorkspaceKey } from "@/workspace/storage/workspace-key";
import { SHARED_WORKSPACE_ID } from "@/workspace/workspace";

/**
 * A browser with no space left refuses a write, at any moment of an edit and its commit. Each write
 * is refused here in turn, once and from there on. Then the space is back, and the person tries
 * again. What a reload finds is read from the database, and each object of git is hashed.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const REPOSITORY = "designs";
const DESIGN = "checkout.design.yaml";
const NOTHING = Number.POSITIVE_INFINITY;
/** LightningFS saves its index and lets go of its files 500 ms after the last use. */
const AFTER_THE_SAVE_MS = 650;

interface Refusal {
  count: number;
  first: number;
  last: number;
  /** Saves of the index, which are writes of one record. */
  indexSaves: number;
  /** Runs once, when the index is on its way to the disk and what it says is fixed. */
  onIndexSave?: (() => void) | undefined;
}

/** By the name of the object store, so each case has a disk of its own and they run side by side. */
const refusals = new Map<string, Refusal>();
const storeNameOf = (workspace: string) => `${getWorkspaceDatabaseName(workspace)}_files`;

const put = IDBObjectStore.prototype.put;
IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
  const refusal = refusals.get(this.name);
  if (refusal !== undefined) {
    refusal.count += 1;
    if (args[1] === "!root") {
      refusal.indexSaves += 1;
      const { onIndexSave } = refusal;
      refusal.onIndexSave = undefined;
      if (onIndexSave !== undefined) queueMicrotask(onIndexSave);
    }
    if (refusal.count >= refusal.first && refusal.count <= refusal.last) {
      throw new DOMException("There is no space for the write.", "QuotaExceededError");
    }
  }
  return put.apply(this, args);
};

const refuse = (workspace: string, first: number, last: number): Refusal => {
  const refusal: Refusal = { count: 0, first, last, indexSaves: 0 };
  refusals.set(storeNameOf(workspace), refusal);
  return refusal;
};
const giveSpace = (workspace: string) => refusals.delete(storeNameOf(workspace));

const settle = (forMs = AFTER_THE_SAVE_MS) => new Promise((resolve) => setTimeout(resolve, forMs));

const seed = async (workspace: string) => {
  await initRepository(workspace, REPOSITORY);
  await writeFile(workspace, REPOSITORY, DESIGN, "replicas: 1\n");
  await commit(workspace, REPOSITORY, "one", AUTHOR);
  await settle();
};

const editAndCommit = async (workspace: string) => {
  await writeFile(workspace, REPOSITORY, DESIGN, "replicas: 2\n");
  await commit(workspace, REPOSITORY, "two", AUTHOR);
};

const listObjects = async (disk: FS.PromisifiedFS): Promise<string[]> => {
  const objects = `/${REPOSITORY}/.git/objects`;
  const folders = (await disk.readdir(objects)).filter((name) => name.length === 2);
  const names = await Promise.all(
    folders.map(async (folder) =>
      (await disk.readdir(`${objects}/${folder}`)).map((rest) => folder + rest),
    ),
  );
  return names.flat();
};

const reloads = { count: 0 };

/**
 * The file system of a page that is loaded now, over the same database. It has a lock of its own, so
 * it must not save: LightningFS writes the index back when it lets go, over what came meanwhile.
 */
const openAsReload = (workspace: string): FS => {
  const databaseName = getWorkspaceDatabaseName(workspace);
  const db = createEncryptedBackend(databaseName, () => readWorkspaceKey(workspace));
  reloads.count += 1;
  return new FS(`${databaseName}-reload-${reloads.count.toString()}`, {
    db: { ...db, saveSuperblock: async () => {} },
  });
};

/** What a page that is loaded now finds. */
const reload = async (workspace: string) => {
  const fs = openAsReload(workspace);
  const dir = `/${REPOSITORY}`;
  const oids = await listObjects(fs.promises);
  const contents = await Promise.all(
    oids.map(async (oid) => {
      const path = `${dir}/.git/objects/${oid.slice(0, 2)}/${oid.slice(2)}`;
      const content = (await fs.promises.readFile(path)) as Uint8Array<ArrayBuffer>;
      return await hasGitObjectName(content, oid);
    }),
  ).catch(() => [false]);
  const committed = await git
    .resolveRef({ fs, dir, ref: "HEAD" })
    .then((oid) => git.readBlob({ fs, dir, oid, filepath: DESIGN }))
    .then(({ blob }) => new TextDecoder().decode(blob));

  return {
    areObjectsWhole: contents.every(Boolean),
    committed,
    file: await fs.promises.readFile(`${dir}/${DESIGN}`, "utf8"),
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
  refusals.clear();
  vi.restoreAllMocks();
});

const ONE_OR_THE_OTHER = expect.stringMatching(/^replicas: [12]\n$/) as string;

interface Case {
  workspace: string;
  first: number;
  last: number;
}

/** One case for each write of `act`: refused once, and refused with all that come after it. */
const listCases = async (name: string, act: (workspace: string) => Promise<void>) => {
  const workspace = `${name}-counted`;
  await seed(workspace);
  const counted = refuse(workspace, NOTHING, NOTHING);
  await act(workspace);
  await settle();

  return Array.from({ length: counted.count }, (_, index) => index + 1).flatMap((first): Case[] => [
    { workspace: `${name}-${first.toString()}-once`, first, last: first },
    { workspace: `${name}-${first.toString()}-on`, first, last: NOTHING },
  ]);
};

/** Does `act` with one case of refusals, and gives the space back after the page has settled. */
const actRefused = async (
  { workspace, first, last }: Case,
  act: (workspace: string) => Promise<void>,
) => {
  await seed(workspace);
  refuse(workspace, first, last);
  await act(workspace).catch(() => undefined);
  await settle();
  giveSpace(workspace);
};

describe("an edit and its commit, in a browser that refuses a write", () => {
  it("is there or not there after a reload, and is made by a second try", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cases = await listCases("edit", editAndCommit);
    expect(cases.length).toBeGreaterThanOrEqual(20);

    const outcomes = await Promise.all(
      cases.map(async (each) => {
        const { workspace } = each;
        await actRefused(each, editAndCommit);
        const afterFailure = await reload(workspace);

        await editAndCommit(workspace);
        await settle();
        const afterSecondTry = await reload(workspace);
        return { workspace, afterFailure, afterSecondTry };
      }),
    );

    expect(outcomes).toEqual(
      outcomes.map(({ workspace }) => ({
        workspace,
        afterFailure: {
          areObjectsWhole: true,
          committed: ONE_OR_THE_OTHER,
          file: ONE_OR_THE_OTHER,
        },
        afterSecondTry: {
          areObjectsWhole: true,
          committed: "replicas: 2\n",
          file: "replicas: 2\n",
        },
      })),
    );
  }, 30_000);

  it("saves the edit by itself once there is space, with no second try", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await seed("waits");
    // The content arrives, and no save of the index does.
    refuse("waits", 2, NOTHING);
    await writeFile("waits", REPOSITORY, "new.design.yaml", "replicas: 3\n").catch(() => undefined);
    await settle();
    giveSpace("waits");

    await vi.waitFor(
      async () => {
        const fs = openAsReload("waits");
        const text = await fs.promises.readFile(`/${REPOSITORY}/new.design.yaml`, "utf8");
        expect(text).toBe("replicas: 3\n");
      },
      { timeout: 5000, interval: 300 },
    );
  }, 10_000);
});

const OLD = `/${REPOSITORY}/old.design.yaml`;
const NEW = `/${REPOSITORY}/new.design.yaml`;

/** The last file of the disk goes, and a new one can get its place in the database. */
const removeAndCreate = async (workspace: string) => {
  const disk = getWorkspaceFilesystem(workspace).promises;
  await disk.writeFile(OLD, "title: Old\n");
  await disk.flush();
  await disk.unlink(OLD);
  await disk.writeFile(NEW, "title: New\n");
  await disk.flush();
};

describe("a file that is deleted, in a browser that refuses a write", () => {
  it("is there with its own content after a reload, or not there", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cases = await listCases("delete", removeAndCreate);

    const outcomes = await Promise.all(
      cases.map(async (each) => {
        const { workspace } = each;
        await actRefused(each, removeAndCreate);
        const disk = openAsReload(workspace).promises;
        const names = await disk.readdir(`/${REPOSITORY}`);
        const read = async (path: string) =>
          names.includes(path.split("/").at(-1) ?? "") ? await disk.readFile(path, "utf8") : "none";
        return { workspace, old: await read(OLD), new: await read(NEW) };
      }),
    );

    expect(outcomes).toEqual(
      outcomes.map(({ workspace }) => ({
        workspace,
        old: expect.stringMatching(/^(?:title: Old\n|none)$/) as string,
        new: expect.stringMatching(/^(?:title: New\n|none)$/) as string,
      })),
    );
  }, 30_000);
});

/** Every file that the index on disk names, and that has no content. */
const listEmptyNames = async (workspace: string): Promise<string[]> => {
  const disk = openAsReload(workspace).promises;
  const walk = async (folder: string): Promise<string[]> => {
    const names = await disk.readdir(folder);
    const nested = await Promise.all(
      names.map(async (name) => {
        const path = folder === "/" ? `/${name}` : `${folder}/${name}`;
        if ((await disk.lstat(path)).isDirectory()) return await walk(path);
        const content = await disk.readFile(path).catch(() => undefined);
        return content === undefined ? [path] : [];
      }),
    );
    return nested.flat();
  };
  return await walk("/");
};

/** `wide` changes the design, deletes one file and adds more. */
const seedTwoBranches = async (workspace: string, addedFiles: number) => {
  await seed(workspace);
  await writeFile(workspace, REPOSITORY, "gone.design.yaml", "title: Gone\n");
  await commit(workspace, REPOSITORY, "gone", AUTHOR);
  await createBranch(workspace, REPOSITORY, "wide");
  await writeFile(workspace, REPOSITORY, DESIGN, "replicas: 2\n");
  await removeFile(workspace, REPOSITORY, "gone.design.yaml");
  for (const name of Array.from(
    { length: addedFiles },
    (_, index) => `added-${index.toString()}`,
  )) {
    await writeFile(workspace, REPOSITORY, `${name}.design.yaml`, `title: ${name}\n`);
  }
  await commit(workspace, REPOSITORY, "wide", AUTHOR);
  await checkoutBranch(workspace, REPOSITORY, "main");
  await settle();
};

describe("a switch of branch, in a browser that refuses a write", () => {
  it("never names a file without its content, also while there is no space", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await seedTwoBranches("switch-counted", 4);
    const counted = refuse("switch-counted", NOTHING, NOTHING);
    await checkoutBranch("switch-counted", REPOSITORY, "wide");
    await settle();
    expect(counted.count).toBeGreaterThanOrEqual(7);

    const firsts = Array.from({ length: counted.count }, (_, index) => index + 1);
    const outcomes = await Promise.all(
      firsts.map(async (first) => {
        const workspace = `switch-${first.toString()}`;
        await seedTwoBranches(workspace, 4);
        refuse(workspace, first, NOTHING);
        await checkoutBranch(workspace, REPOSITORY, "wide").catch(() => undefined);
        const atOnce = await listEmptyNames(workspace);
        await settle(1500);
        const whileThereIsNoSpace = await listEmptyNames(workspace);
        giveSpace(workspace);
        await checkoutBranch(workspace, REPOSITORY, "wide");
        await settle();
        return [
          ...atOnce,
          ...whileThereIsNoSpace,
          ...(await listEmptyNames(workspace)),
          await openAsReload(workspace).promises.readFile(`/${REPOSITORY}/${DESIGN}`, "utf8"),
        ];
      }),
    );

    expect(outcomes).toEqual(firsts.map(() => ["replicas: 2\n"]));
  }, 60_000);

  it("saves the index a few times, and not once for each file", async () => {
    await seedTwoBranches("switch-many", 40);
    const counted = refuse("switch-many", NOTHING, NOTHING);
    await checkoutBranch("switch-many", REPOSITORY, "wide");
    await settle();

    expect(counted.count).toBeGreaterThan(40);
    expect(counted.indexSaves).toBeLessThanOrEqual(3);
  }, 20_000);
});

describe.each([["overlap-account"], [SHARED_WORKSPACE_ID]])(
  "writes and deletes that overlap, in %s",
  (workspace) => {
    it("keep the content of a new file while others are deleted", async () => {
      const disk = getWorkspaceFilesystem(workspace).promises;
      await disk.mkdir("/overlap");
      await disk.writeFile("/overlap/first", "First");
      await disk.writeFile("/overlap/last", "Last");
      await disk.flush();

      await disk.unlink("/overlap/first");
      const saves = refuse(workspace, NOTHING, NOTHING);
      saves.onIndexSave = () => void disk.unlink("/overlap/last");
      await Promise.all([disk.flush(), disk.writeFile("/overlap/new", "New")]);
      await disk.flush();
      await settle();

      expect(await disk.readdir("/overlap")).toEqual(["new"]);
      expect(await disk.readFile("/overlap/new", "utf8")).toBe("New");
      expect(await listEmptyNames(workspace)).toEqual([]);
    });

    it("keep the content that a save in progress still names", async () => {
      const disk = getWorkspaceFilesystem(workspace).promises;
      await disk.mkdir("/saving");
      await disk.writeFile("/saving/deleted", "Deleted");
      await disk.flush();

      const saves = refuse(workspace, NOTHING, NOTHING);
      saves.onIndexSave = () => void disk.unlink("/saving/deleted");
      await disk.flush();
      expect(await disk.readdir("/saving")).toEqual([]);

      // The tab is closed here, before the next save.
      expect(await listEmptyNames(workspace)).toEqual([]);
      const reloaded = openAsReload(workspace).promises;
      expect(await reloaded.readFile("/saving/deleted", "utf8")).toBe("Deleted");
    });

    it("do not bring back a file that is deleted while its new content is on its way", async () => {
      const disk = getWorkspaceFilesystem(workspace).promises;
      await disk.mkdir("/deleted");
      await disk.writeFile("/deleted/file", "Old");

      await Promise.all([disk.writeFile("/deleted/file", "New"), disk.unlink("/deleted/file")]);

      expect(await disk.readdir("/deleted")).toEqual([]);
    });
  },
);

describe("content that no file uses", () => {
  it("is not made by a delete that takes a folder for a file", async () => {
    const disk = getWorkspaceFilesystem("folder").promises;
    await disk.mkdir("/folder");
    await disk.writeFile("/folder/file", "Content");

    await expect(disk.unlink("/folder")).rejects.toMatchObject({ code: "EISDIR" });
    expect(await disk.readFile("/folder/file", "utf8")).toBe("Content");
  });

  it("goes when a file is written over or deleted", async () => {
    const disk = getWorkspaceFilesystem("space").promises;
    await disk.mkdir("/space");
    await disk.writeFile("/space/kept", "One");
    await disk.writeFile("/space/kept", "Two");
    await disk.writeFile("/space/deleted", "Three");
    await disk.unlink("/space/deleted");
    await settle();

    const { ino } = await disk.lstat("/space/kept");
    const storeName = getWorkspaceDatabaseName("space");
    const keys = await new Promise((resolve, reject) => {
      const opening = indexedDB.open(storeName);
      opening.onerror = () => {
        reject(new Error("The database did not open."));
      };
      opening.onsuccess = () => {
        const store = opening.result
          .transaction(storeNameOf("space"))
          .objectStore(storeNameOf("space"));
        const reading = store.getAllKeys();
        reading.onsuccess = () => {
          opening.result.close();
          resolve(reading.result);
        };
      };
    });
    expect(keys).toEqual([ino, "!root"]);
  });

  it("is not taken from another tab that has the files now", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const disk = getWorkspaceFilesystem("stolen").promises;
    await disk.mkdir("/stolen");
    await disk.writeFile("/stolen/file", "Content");
    await disk.flush();

    // The delete is not saved. The lock is a lease in a browser with no Web Locks, and it ends here.
    const backend = (disk as unknown as { _backend: { _mutex: { has: () => Promise<boolean> } } })
      ._backend;
    refuse("stolen", 1, NOTHING);
    vi.spyOn(backend._mutex, "has").mockResolvedValueOnce(false);
    await disk.unlink("/stolen/file");
    await settle(1200);
    giveSpace("stolen");
    await disk.writeFile("/stolen/other", "Other");
    await disk.flush();

    expect(await listEmptyNames("stolen")).toEqual([]);
  });
});

describe("a tab whose files are not all on disk", () => {
  it("asks before it closes, from a save that is refused until one works", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const listeners = new Set<unknown>();
    vi.stubGlobal("addEventListener", (_name: string, listener: unknown) =>
      listeners.add(listener),
    );
    vi.stubGlobal("removeEventListener", (_name: string, listener: unknown) =>
      listeners.delete(listener),
    );
    await seed("closing");
    expect(listeners.size).toBe(0);

    // The content arrives, and no save of the index does.
    refuse("closing", 2, NOTHING);
    await writeFile("closing", REPOSITORY, "new.design.yaml", "title: New\n").catch(
      () => undefined,
    );
    expect(listeners.size).toBe(1);
    await settle();
    expect(listeners.size).toBe(1);

    giveSpace("closing");
    await vi.waitFor(() => expect(listeners.size).toBe(0), { timeout: 5000 });
    const text = await openAsReload("closing").promises.readFile(
      `/${REPOSITORY}/new.design.yaml`,
      "utf8",
    );
    expect(text).toBe("title: New\n");
  }, 10_000);
});

describe("a save that the browser refuses while the files are in use", () => {
  it("is tried again, although the files are never let go", async () => {
    await seed("busy");
    // The content arrives, and no save of the index does.
    refuse("busy", 2, NOTHING);
    await writeFile("busy", REPOSITORY, "new.design.yaml", "title: New\n").catch(() => undefined);
    const reading = setInterval(() => void readFile("busy", REPOSITORY, DESIGN), 200);
    await settle();
    giveSpace("busy");

    await vi.waitFor(
      async () => {
        const fs = openAsReload("busy");
        const text = await fs.promises.readFile(`/${REPOSITORY}/new.design.yaml`, "utf8");
        expect(text).toBe("title: New\n");
      },
      { timeout: 4000, interval: 300 },
    );
    clearInterval(reading);
  }, 10_000);
});

describe("files that were only read, where the save on letting go is refused", () => {
  it("are let go once there is space, with no further use", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const listeners = new Set<unknown>();
    vi.stubGlobal("addEventListener", (_name: string, listener: unknown) =>
      listeners.add(listener),
    );
    vi.stubGlobal("removeEventListener", (_name: string, listener: unknown) =>
      listeners.delete(listener),
    );
    await seed("read-only");

    refuse("read-only", 1, NOTHING);
    await readFile("read-only", REPOSITORY, DESIGN);
    await settle();
    expect(listeners.size).toBe(1);

    giveSpace("read-only");
    await vi.waitFor(() => expect(listeners.size).toBe(0), { timeout: 5000 });
  }, 10_000);
});

describe("two tabs on one repository, where the save of one was refused", () => {
  it("keep the edits of both, and the second waits for the first", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await seed("tabs");
    vi.resetModules();
    const otherTab = await import("@/workspace/storage/working-tree");
    const progress = { isOtherDone: false };

    // The content arrives, and no save of the index does.
    refuse("tabs", 2, NOTHING);
    await writeFile("tabs", REPOSITORY, "first.design.yaml", "title: First\n").catch(
      () => undefined,
    );
    const other = otherTab
      .writeFile("tabs", REPOSITORY, "second.design.yaml", "title: Second\n")
      .then(() => {
        progress.isOtherDone = true;
      });
    await settle();
    expect(progress.isOtherDone).toBe(false);

    giveSpace("tabs");
    await other;
    const readBoth = async () => {
      const disk = openAsReload("tabs").promises;
      return await Promise.all(
        ["first", "second"].map((name) =>
          disk.readFile(`/${REPOSITORY}/${name}.design.yaml`, "utf8"),
        ),
      );
    };
    expect(await readBoth()).toEqual(["title: First\n", "title: Second\n"]);

    // Longer than the time to the next try of the first tab, which must not save its own index now.
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(await readBoth()).toEqual(["title: First\n", "title: Second\n"]);
    await writeFile("tabs", REPOSITORY, "first.design.yaml", "title: First again\n");
    expect(await readBoth()).toEqual(["title: First again\n", "title: Second\n"]);
  }, 20_000);
});

describe.each([["turns-account"], [SHARED_WORKSPACE_ID]])(
  "two tabs that take turns, in %s",
  (workspace) => {
    it("do not put the content of one over a file of the other", async () => {
      const first = getWorkspaceFilesystem(workspace).promises;
      await first.mkdir("/turns");
      await first.writeFile("/turns/a1", "A1");
      await first.flush();
      await settle(900);

      vi.resetModules();
      const otherTab = await import("@/workspace/storage/filesystem");
      const second = otherTab.getWorkspaceFilesystem(workspace).promises;
      // A new file takes two inodes and a write over a file takes one. After this write, the new files
      // here get the inodes that the first tab would give next.
      await second.writeFile("/turns/a1", "A1");
      await second.writeFile("/turns/b1", "B1");
      await second.writeFile("/turns/b2", "B2");
      await second.flush();
      await settle(900);

      await first.writeFile("/turns/a2", "A2");
      await first.writeFile("/turns/a3", "A3");
      await first.flush();

      const disk = openAsReload(workspace).promises;
      const names = ["a1", "a2", "a3", "b1", "b2"];
      const contents = await Promise.all(
        names.map((name) => disk.readFile(`/turns/${name}`, "utf8").catch(() => "none")),
      );
      expect(contents).toEqual(["A1", "A2", "A3", "B1", "B2"]);
    }, 10_000);
  },
);

describe("an object of git with no content", () => {
  it("is written again by the next commit that needs it", async () => {
    await seed("lost");
    const disk = getWorkspaceFilesystem("lost").promises;
    const { oid } = await git.hashBlob({ object: "replicas: 2\n" });
    const folder = `/${REPOSITORY}/.git/objects/${oid.slice(0, 2)}`;
    await disk.mkdir(folder).catch(() => undefined);
    await disk.writeFile(`${folder}/${oid.slice(2)}`, new Uint8Array([1, 2, 3]));

    await expect(disk.stat(`${folder}/${oid.slice(2)}`)).rejects.toMatchObject({ code: "ENOENT" });
    await editAndCommit("lost");
    await settle();

    expect(await reload("lost")).toEqual({
      areObjectsWhole: true,
      committed: "replicas: 2\n",
      file: "replicas: 2\n",
    });
  });

  it("is not the same as one that this browser has no key for", async () => {
    await seed("locked");
    const disk = getWorkspaceFilesystem("locked").promises;
    const [oid = ""] = await listObjects(disk);
    const backend = (disk as unknown as { _backend: { _idb: { readFile: () => unknown } } })
      ._backend;
    vi.spyOn(backend._idb, "readFile").mockRejectedValue(new WrongKeyError());

    const path = `/${REPOSITORY}/.git/objects/${oid.slice(0, 2)}/${oid.slice(2)}`;
    expect((await disk.stat(path)).isFile()).toBe(true);
  });
});

describe("a database that does not open", () => {
  it("opens on a second try", async () => {
    await seed("closed");
    const get = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(() => {
      throw new DOMException("The connection is closing.", "InvalidStateError");
    });
    await expect(readFile("closed", REPOSITORY, DESIGN)).rejects.toThrow("closing");
    get.mockRestore();

    expect(await readFile("closed", REPOSITORY, DESIGN)).toBe("replicas: 1\n");
  });

  it.each([["refused-open"], [SHARED_WORKSPACE_ID]])(
    "opens on a second try after the browser refused to open it, in %s",
    async (workspace) => {
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      await seed(workspace);
      // LightningFS has let go of the files, and closed the database.
      const open = vi.spyOn(indexedDB, "open").mockImplementation(() => {
        throw new DOMException("Internal error opening backing store.", "UnknownError");
      });
      await expect(readFile(workspace, REPOSITORY, DESIGN)).rejects.toThrow("backing store");
      await settle();
      const saidOnce = errors.mock.calls.length;
      await settle(2500);
      expect(errors.mock.calls.length).toBe(saidOnce);
      open.mockRestore();

      expect(await readFile(workspace, REPOSITORY, DESIGN)).toBe("replicas: 1\n");
    },
    10_000,
  );
});
