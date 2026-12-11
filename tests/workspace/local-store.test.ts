import { describe, expect, it } from "vitest";

import { parseStoreSegment, SHARED_STORE, toAccountStore } from "@/workspace/local-store";
import { SHARED_WORKSPACE_ID, toAccountWorkspaceId } from "@/workspace/workspace";

describe("the address of a store in this browser", () => {
  it("addresses the shared store as public", () => {
    expect(SHARED_STORE).toEqual({ workspaceId: SHARED_WORKSPACE_ID, addressSegment: "public" });
    expect(parseStoreSegment("public")).toEqual({ kind: "shared" });
  });

  it("addresses an account's store by its login, in the account's workspace", () => {
    expect(toAccountStore({ accountId: "4211337", login: "ada" })).toEqual({
      workspaceId: toAccountWorkspaceId("4211337"),
      addressSegment: "ada",
    });
    expect(parseStoreSegment("ada")).toEqual({ kind: "account", addressSegment: "ada" });
  });

  it("gives the account whose login is public an address that is not the shared store's", () => {
    const store = toAccountStore({ accountId: "1", login: "public" });

    expect(store.addressSegment).toBe("~public");
    expect(parseStoreSegment(store.addressSegment)).toEqual({
      kind: "account",
      addressSegment: "~public",
    });
  });

  it("knows an address from before ADR-047, which named a repository", () => {
    expect(parseStoreSegment("local-0f8e4c2a-1b3d-4e5f-8a9b-0c1d2e3f4a5b")).toEqual({
      kind: "legacy",
    });
    expect(parseStoreSegment("local-ada")).toEqual({
      kind: "account",
      addressSegment: "local-ada",
    });
  });
});
