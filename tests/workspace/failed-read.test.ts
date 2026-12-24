import "fake-indexeddb/auto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import {
  initRepository,
  listWorkingPaths,
  moveFile,
  readFile,
  writeFile,
} from "@/workspace/storage/working-tree";
import { findDesignRepository, readRepositories } from "@/workspace/storage/workspace";

/**
 * A read that fails says nothing about what is there. Taken for an empty answer, it shows a person
 * no designs where there are some, and lets a rename write over one.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const CHECKOUT = "checkout.design.yaml";
const PAYMENTS = "payments.design.yaml";

const seed = async () => {
  const workspace = (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-");
  await initRepository(workspace, "local-a");
  await writeFile(workspace, "local-a", CHECKOUT, "title: Checkout\n");
  await writeFile(workspace, "local-a", PAYMENTS, "title: Payments\n");
  await commit(workspace, "local-a", "Add them", AUTHOR);
  return { workspace, disk: getWorkspaceFilesystem(workspace).promises };
};

const refusal = () => new DOMException("The connection is closing.", "InvalidStateError");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a read that fails", () => {
  it("is not a file that is missing", async () => {
    const { workspace, disk } = await seed();
    vi.spyOn(disk, "readFile").mockRejectedValue(refusal());

    await expect(readFile(workspace, "local-a", CHECKOUT)).rejects.toThrow(
      "The connection is closing.",
    );
  });

  it("does not let a move write over the file at the new path", async () => {
    const { workspace, disk } = await seed();
    vi.spyOn(disk, "readFile").mockRejectedValue(refusal());
    const move = { from: CHECKOUT, to: PAYMENTS, text: "title: Payments\nnodes: {}\n" };

    await expect(moveFile(workspace, "local-a", move)).rejects.toThrow();
    vi.restoreAllMocks();

    expect(await readFile(workspace, "local-a", PAYMENTS)).toBe("title: Payments\n");
    expect(await readFile(workspace, "local-a", CHECKOUT)).toBe("title: Checkout\n");
  });

  it("is not a browser with no designs", async () => {
    const { workspace, disk } = await seed();
    vi.spyOn(disk, "readdir").mockRejectedValue(refusal());

    await expect(readRepositories(workspace)).rejects.toThrow("The connection is closing.");
    await expect(findDesignRepository(workspace, "checkout")).rejects.toThrow();
  });
});

describe("a path with nothing at it", () => {
  it("is an empty answer", async () => {
    const { workspace } = await seed();

    expect(await readFile(workspace, "local-a", "none.design.yaml")).toBeUndefined();
    expect(await readFile(workspace, "no-repository", CHECKOUT)).toBeUndefined();
    expect(await readFile(workspace, "local-a", `${CHECKOUT}/below`)).toBeUndefined();
    expect(await listWorkingPaths(workspace, "no-repository")).toEqual([]);
    expect(await readRepositories(`${workspace}-empty`)).toEqual([]);
  });
});
