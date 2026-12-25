import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type BranchKey,
  moveRememberedBranch,
  readRememberedBranch,
  writeRememberedBranch,
} from "@/workspace/storage/last-branch";
import {
  readRecentDesigns,
  removeRecentDesigns,
  renameRecent,
  writeRecentDesign,
} from "@/workspace/storage/recent";

/**
 * The two pointers that name a design, after a rename. Plan 4, step 1.
 *
 * A `Map` stands in for `localStorage`, because the `node` project has none.
 */

const storeIn = (entries: Map<string, string>) => ({
  getItem: (name: string) => entries.get(name) ?? null,
  setItem: (name: string, value: string) => {
    entries.set(name, value);
  },
  removeItem: (name: string) => {
    entries.delete(name);
  },
});

const WORKSPACE = "test-user";
const REPOSITORY = "github.com/acme/platform";

const keyFor = (designPath: string): BranchKey => ({
  workspaceId: WORKSPACE,
  repositoryId: REPOSITORY,
  designPath,
});

beforeEach(() => {
  vi.stubGlobal("localStorage", storeIn(new Map()));
});

describe("the recent designs, after a rename", () => {
  it("lists the design under its new name, in its old place", () => {
    writeRecentDesign(WORKSPACE, REPOSITORY, "checkout", 1);
    writeRecentDesign(WORKSPACE, REPOSITORY, "payments", 2);

    renameRecent(WORKSPACE, REPOSITORY, { from: "checkout", to: "checkout-v2" });

    expect(readRecentDesigns(WORKSPACE, 5)).toEqual([
      { repositoryId: REPOSITORY, design: "payments", openedAtMs: 2 },
      { repositoryId: REPOSITORY, design: "checkout-v2", openedAtMs: 1 },
    ]);
  });

  it("drops an older open of a design that had the new name", () => {
    writeRecentDesign(WORKSPACE, REPOSITORY, "checkout-v2", 1);
    writeRecentDesign(WORKSPACE, REPOSITORY, "checkout", 2);

    renameRecent(WORKSPACE, REPOSITORY, { from: "checkout", to: "checkout-v2" });

    expect(readRecentDesigns(WORKSPACE, 5)).toEqual([
      { repositoryId: REPOSITORY, design: "checkout-v2", openedAtMs: 2 },
    ]);
  });

  it("leaves the same name in another repository alone", () => {
    writeRecentDesign(WORKSPACE, "github.com/acme/other", "checkout", 1);
    writeRecentDesign(WORKSPACE, REPOSITORY, "checkout", 2);

    renameRecent(WORKSPACE, REPOSITORY, { from: "checkout", to: "checkout-v2" });

    expect(readRecentDesigns(WORKSPACE, 5)).toEqual([
      { repositoryId: REPOSITORY, design: "checkout-v2", openedAtMs: 2 },
      { repositoryId: "github.com/acme/other", design: "checkout", openedAtMs: 1 },
    ]);
  });
});

describe("the recent designs, after a repository leaves this browser", () => {
  it("lists only the designs of the other repositories", () => {
    writeRecentDesign(WORKSPACE, "github.com/acme/other", "ledger", 1);
    writeRecentDesign(WORKSPACE, REPOSITORY, "checkout", 2);

    removeRecentDesigns(WORKSPACE, REPOSITORY);

    expect(readRecentDesigns(WORKSPACE, 5)).toEqual([
      { repositoryId: "github.com/acme/other", design: "ledger", openedAtMs: 1 },
    ]);
  });
});

describe("the remembered branch, after a rename", () => {
  it("moves to the new path and leaves the old key empty", () => {
    writeRememberedBranch(keyFor("checkout.design.yaml"), "experiment");

    moveRememberedBranch(keyFor("checkout.design.yaml"), keyFor("checkout-v2.design.yaml"));

    expect(readRememberedBranch(keyFor("checkout-v2.design.yaml"))).toBe("experiment");
    expect(readRememberedBranch(keyFor("checkout.design.yaml"))).toBeUndefined();
  });

  it("stores nothing when nothing was stored, and clears what the new path held", () => {
    writeRememberedBranch(keyFor("checkout-v2.design.yaml"), "stale");

    moveRememberedBranch(keyFor("checkout.design.yaml"), keyFor("checkout-v2.design.yaml"));

    expect(readRememberedBranch(keyFor("checkout-v2.design.yaml"))).toBeUndefined();
  });
});

describe("the recent designs, after a design is opened again", () => {
  it("lists it once, as the newest", () => {
    writeRecentDesign(WORKSPACE, REPOSITORY, "checkout", 1);
    writeRecentDesign(WORKSPACE, REPOSITORY, "payments", 2);
    writeRecentDesign(WORKSPACE, REPOSITORY, "checkout", 3);

    expect(readRecentDesigns(WORKSPACE, 5)).toEqual([
      { repositoryId: REPOSITORY, design: "checkout", openedAtMs: 3 },
      { repositoryId: REPOSITORY, design: "payments", openedAtMs: 2 },
    ]);
  });
});
