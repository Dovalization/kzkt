import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { getWorkspaceDatabaseName } from "@/workspace/storage/filesystem";
import { SHARED_WORKSPACE_ID, toAccountWorkspaceId } from "@/workspace/workspace";

describe("the two homes in this browser", () => {
  it("keeps the shared store in a database that no account id can name", () => {
    expect(getWorkspaceDatabaseName(SHARED_WORKSPACE_ID)).toBe("kzkt-shared");
    expect(getWorkspaceDatabaseName(toAccountWorkspaceId("shared"))).toBe("kzkt-workspace-shared");
  });

  it("keeps the name of each account store made before the shared one", () => {
    expect(toAccountWorkspaceId("4211337")).toBe("4211337");
    expect(toAccountWorkspaceId("ada@example.com")).toBe("ada@example.com");
    expect(getWorkspaceDatabaseName(toAccountWorkspaceId("4211337"))).toBe(
      "kzkt-workspace-4211337",
    );
  });

  it("never gives the shared workspace to an account, and gives two accounts two workspaces", () => {
    const accountIds = ["~shared", "shared", "~", "~~shared", "~public", "public"];
    const workspaceIds = accountIds.map(toAccountWorkspaceId);

    expect(workspaceIds).not.toContain(SHARED_WORKSPACE_ID);
    expect(new Set(workspaceIds).size).toBe(accountIds.length);
  });
});
