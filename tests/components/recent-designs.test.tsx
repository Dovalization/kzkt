import "fake-indexeddb/auto";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RecentDesigns } from "@/components/workspace/recent-designs";
import { SHARED_STORE, toAccountStore } from "@/workspace/local-store";
import { commit } from "@/workspace/storage/history";
import { writeRecentDesign } from "@/workspace/storage/recent";
import { writeOrigin } from "@/workspace/storage/remote";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { LocalStore } from "@/workspace/local-store";

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const OPENED_AT_MS = 1_700_000_000_000;
const TEXT = "schema: sdc/design@2\ntitle: Checkout\n";

const ACCOUNT_STORE = toAccountStore({ accountId: "recent-test", login: "ada" });

/** One design in one repository of the store, opened once, and its remote when it has one. */
const openedIn = async (store: LocalStore, projectPath?: string) => {
  const { workspaceId } = store;
  await initRepository(workspaceId, "checkout-home");
  await writeFile(workspaceId, "checkout-home", "checkout.design.yaml", TEXT);
  await commit(workspaceId, "checkout-home", "Add checkout", AUTHOR);
  if (projectPath !== undefined) {
    await writeOrigin(workspaceId, "checkout-home", {
      gitProvider: "github",
      host: "github.com",
      projectPath,
    });
  }
  writeRecentDesign(workspaceId, "checkout-home", "checkout", OPENED_AT_MS);
};

describe("the second line of a recent design", () => {
  it("says the account store by its name, not the title again", async () => {
    await openedIn(ACCOUNT_STORE);

    render(<RecentDesigns stores={[ACCOUNT_STORE]} />);

    expect(await screen.findByText("My local designs")).toBeInTheDocument();
    expect(screen.getAllByText("checkout")).toHaveLength(1);
  });

  it("says the shared store by its name", async () => {
    await openedIn(SHARED_STORE);

    render(<RecentDesigns stores={[SHARED_STORE]} />);

    expect(await screen.findByText("Shared in this browser")).toBeInTheDocument();
  });

  it("names the remote's owner and repository when the design has one", async () => {
    const store = toAccountStore({ accountId: "recent-remote-test", login: "grace" });
    await openedIn(store, "acme/platform");

    render(<RecentDesigns stores={[store]} />);

    expect(await screen.findByText("acme/platform")).toBeInTheDocument();
  });
});

describe("the recent designs of two stores", () => {
  it("lists the opens of both, newest first", async () => {
    const older = toAccountStore({ accountId: "recent-older-test", login: "lin" });
    const newer = toAccountStore({ accountId: "recent-newer-test", login: "mo" });
    await openedIn(older, "acme/older");
    await openedIn(newer, "acme/newer");
    writeRecentDesign(newer.workspaceId, "checkout-home", "checkout", OPENED_AT_MS + 1);

    render(<RecentDesigns stores={[older, newer]} />);

    await screen.findByText("acme/older");
    const keptIn = screen.getAllByText(/^acme\//).map((element) => element.textContent);
    expect(keptIn).toEqual(["acme/newer", "acme/older"]);
  });
});
