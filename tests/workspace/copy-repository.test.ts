import "fake-indexeddb/auto";

import { describe, expect, it, vi } from "vitest";

import { toRepositoryId } from "@/workspace/repository";
import { findEncryptedBackend, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, readLog } from "@/workspace/storage/history";
import { writeOrigin } from "@/workspace/storage/remote";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import { copyRepository, findDesignRepository } from "@/workspace/storage/workspace";
import { SHARED_WORKSPACE_ID, toAccountWorkspaceId } from "@/workspace/workspace";

const ACCOUNT = toAccountWorkspaceId("4242");
const AUTHOR = { name: "Ada", email: "ada@example.com" };

/** A shared repository with one commit and an edit that is not committed. */
const createSharedDesign = async (id: string, name: string) => {
  await initRepository(SHARED_WORKSPACE_ID, id);
  await writeFile(SHARED_WORKSPACE_ID, id, `${name}.design.yaml`, `title: ${name}\n`);
  await commit(SHARED_WORKSPACE_ID, id, `Add ${name}`, AUTHOR);
  await writeFile(SHARED_WORKSPACE_ID, id, `${name}.design.yaml`, `title: ${name}, edited\n`);
};

const copyToAccount = (id: string) =>
  copyRepository({ fromWorkspaceId: SHARED_WORKSPACE_ID, toWorkspaceId: ACCOUNT, id });

describe("a copy of a repository between the stores of this browser", () => {
  it("copies the history and the edit that is not committed, encrypted in the account's store", async () => {
    await createSharedDesign("local-copied", "copied");

    await copyToAccount("local-copied");

    expect(await readFile(ACCOUNT, "local-copied", "copied.design.yaml")).toBe(
      "title: copied, edited\n",
    );
    const history = await readLog(ACCOUNT, "local-copied");
    expect(history.map((entry) => entry.message.trim())).toEqual(["Add copied"]);
    expect(await findDesignRepository(ACCOUNT, "copied")).toBe("local-copied");
    expect(await readFile(SHARED_WORKSPACE_ID, "local-copied", "copied.design.yaml")).toBe(
      "title: copied, edited\n",
    );

    const stat = await getWorkspaceFilesystem(ACCOUNT).promises.lstat(
      "/local-copied/copied.design.yaml",
    );
    const kind = await findEncryptedBackend(ACCOUNT)?.readStoredKind(Number(stat.ino));
    expect(kind).toBe("encrypted");
  });

  it("refuses a design name that the other store has, and writes nothing", async () => {
    await initRepository(ACCOUNT, "local-mine");
    await writeFile(ACCOUNT, "local-mine", "payments.design.yaml", "title: payments\n");
    await createSharedDesign("local-payments", "payments");

    await expect(copyToAccount("local-payments")).rejects.toThrow(
      "There is a design called payments already.",
    );
    await expect(
      getWorkspaceFilesystem(ACCOUNT).promises.readdir("/local-payments"),
    ).rejects.toThrow();
  });

  it("refuses a repository that the other store holds, and keeps what is there", async () => {
    await createSharedDesign("local-held", "held");
    await initRepository(ACCOUNT, "local-held");
    await writeFile(ACCOUNT, "local-held", "kept.design.yaml", "title: kept\n");

    await expect(copyToAccount("local-held")).rejects.toThrow("in that store already");

    expect(await readFile(ACCOUNT, "local-held", "kept.design.yaml")).toBe("title: kept\n");
  });

  it("refuses a repository with a remote", async () => {
    const origin = { gitProvider: "github", host: "github.com", projectPath: "ada/designs" };
    const cloneId = toRepositoryId(origin);
    await createSharedDesign(cloneId, "remote");
    await writeOrigin(SHARED_WORKSPACE_ID, cloneId, origin);

    await expect(copyToAccount(cloneId)).rejects.toThrow("with a remote");
  });

  it("leaves nothing in the target when the copy stops halfway", async () => {
    await createSharedDesign("local-halfway", "halfway");
    const target = getWorkspaceFilesystem(ACCOUNT).promises;
    const write = target.writeFile.bind(target);
    const writes = { count: 0 };
    const spy = vi.spyOn(target, "writeFile").mockImplementation(async (...args) => {
      writes.count += 1;
      if (writes.count === 3) throw new Error("The disk is full.");
      await write(...args);
    });

    await expect(copyToAccount("local-halfway")).rejects.toThrow("The disk is full.");
    spy.mockRestore();
    await expect(target.readdir("/local-halfway")).rejects.toThrow();
  });
});
