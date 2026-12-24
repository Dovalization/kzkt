import "fake-indexeddb/auto";

import FS from "@isomorphic-git/lightning-fs";
import * as git from "isomorphic-git";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WrongKeyError } from "@/workspace/encrypted-file";
import { createEncryptedBackend } from "@/workspace/storage/encrypted-backend";
import { getWorkspaceDatabaseName, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { hasGitObjectName } from "@/workspace/storage/git-object";
import { commit } from "@/workspace/storage/history";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import { readWorkspaceKey } from "@/workspace/storage/workspace-key";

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
}

/** By the name of the object store, so each case has a disk of its own and they run side by side. */
const refusals = new Map<string, Refusal>();
const storeNameOf = (workspace: string) => `${getWorkspaceDatabaseName(workspace)}_files`;

const put = IDBObjectStore.prototype.put;
IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
  const refusal = refusals.get(this.name);
  if (refusal !== undefined) {
    refusal.count += 1;
    if (refusal.count >= refusal.first && refusal.count <= refusal.last) {
      throw new DOMException("There is no space for the write.", "QuotaExceededError");
    }
  }
  return put.apply(this, args);
};

const refuse = (workspace: string, first: number, last: number): Refusal => {
  const refusal = { count: 0, first, last };
  refusals.set(storeNameOf(workspace), refusal);
  return refusal;
};
const giveSpace = (workspace: string) => refusals.delete(storeNameOf(workspace));

const settle = () => new Promise((resolve) => setTimeout(resolve, AFTER_THE_SAVE_MS));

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
});
