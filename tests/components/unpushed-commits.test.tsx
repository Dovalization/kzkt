import "fake-indexeddb/auto";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { writeRef } from "isomorphic-git";
import { beforeEach, describe, expect, it, vi } from "vitest";

const query = { text: "" };
const saveAsFile = vi.hoisted(() => vi.fn<(content: BlobPart, fileName: string) => void>());
vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/github.com/acme/designs",
  useSearchParams: () => new URLSearchParams(query.text),
}));
vi.mock("@/components/designs/save-as-file", () => ({ saveAsFile }));

import { UnpushedCommits } from "@/components/workspace/unpushed-commits";
import { toRepositoryId } from "@/workspace/repository";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit } from "@/workspace/storage/history";
import { createBranch } from "@/workspace/storage/refs";
import { writeOrigin } from "@/workspace/storage/remote";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

/** A person who has no way in any more learns that the work in this browser is still here. */

const ORIGIN = { gitProvider: "github", host: "github.com", projectPath: "acme/designs" };
const ID = toRepositoryId(ORIGIN);
const AUTHOR = { name: "Ada", email: "ada@example.com" };
const ORDERS = "systems/orders.design.yaml";

const mount = async () => {
  const workspace = (expect.getState().currentTestName ?? "").replace(/[^a-z0-9]+/gi, "-");
  await initRepository(workspace, ID);
  await writeOrigin(workspace, ID, ORIGIN);
  const write = (path: string, title: string) =>
    writeFile(workspace, ID, path, `title: ${title}\n`);
  await write("plan.design.yaml", "Plan");
  await write(ORDERS, "Orders");
  const value = (await commit(workspace, ID, "Sent", AUTHOR)) ?? "";
  const disk = { fs: getWorkspaceFilesystem(workspace), dir: `/${ID}` };
  await writeRef({ ...disk, ref: "refs/remotes/origin/main", value, force: true });
  return {
    workspace,
    write,
    commitAll: () => commit(workspace, ID, "Not sent", AUTHOR),
    show: (designPath?: string) =>
      render(<UnpushedCommits workspaceId={workspace} origin={ORIGIN} designPath={designPath} />),
  };
};

beforeEach(() => {
  query.text = "";
  saveAsFile.mockReset();
});

describe("work that only this browser has, on the page of a repository", () => {
  it("is counted in commits, with a backup of them", async () => {
    const { write, commitAll, show } = await mount();
    await write("plan.design.yaml", "Two");
    await commitAll();
    await write("plan.design.yaml", "Three");
    await commitAll();
    show();
    expect(await screen.findByText("2 commits not pushed yet.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Export/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Download backup" }));
    await waitFor(() => expect(saveAsFile).toHaveBeenCalledTimes(1));
    const [content, fileName] = saveAsFile.mock.calls[0] ?? [];
    expect(fileName).toBe("main.bundle");
    expect(new TextDecoder().decode((content as Uint8Array).slice(0, 15))).toBe("# v2 git bundle");
  });

  it("is named where it is in no commit, with each file that a backup does not have", async () => {
    const { write, show } = await mount();
    await write(ORDERS, "Orders by me");
    show();
    expect(await screen.findByText("Your changes on main are not committed.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Download backup" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Export orders.design.yaml" }));
    const file = await screen.findByRole("textbox", { name: "Design file" });
    await waitFor(() => expect(file).toHaveValue("title: Orders by me\n"));
  });

  it("is counted on the branch that the address names", async () => {
    const { workspace, write, commitAll, show } = await mount();
    await createBranch(workspace, ID, "feat/x");
    await write("plan.design.yaml", "On the branch");
    await commitAll();
    query.text = "branch=main";
    const { container } = show();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(container).toBeEmptyDOMElement();
    query.text = "branch=feat%2Fx";
    show();
    expect(await screen.findByText("1 commit not pushed yet.")).toBeVisible();
  });
});

describe("work that only this browser has, on the page of a design", () => {
  it("is the file of that design, as it is here", async () => {
    const { write, commitAll, show } = await mount();
    await write(ORDERS, "Committed");
    await commitAll();
    await write(ORDERS, "And changed");
    show(ORDERS);
    expect(
      await screen.findByText("1 commit not pushed yet. Your changes on main are not committed."),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Download backup" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Export design file" }));
    const file = await screen.findByRole("textbox", { name: "Design file" });
    await waitFor(() => expect(file).toHaveValue("title: And changed\n"));
  });

  it("says nothing of changes to another design, and has the backup where the file is not here", async () => {
    const { write, commitAll, show } = await mount();
    await write(ORDERS, "Orders by me");
    const other = show("plan.design.yaml");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(other.container).toBeEmptyDOMElement();

    await commitAll();
    show("gone.design.yaml");
    expect(await screen.findByText("1 commit not pushed yet.")).toBeVisible();
    expect(screen.getAllByRole("button").map(({ textContent }) => textContent)).toEqual([
      "Download backup",
    ]);
  });
});

describe("a browser with no work of its own", () => {
  it("says nothing, with a copy and with none", async () => {
    const { show } = await mount();
    const withCopy = show();
    const none = render(<UnpushedCommits workspaceId="nobody" origin={ORIGIN} />);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(withCopy.container).toBeEmptyDOMElement();
    expect(none.container).toBeEmptyDOMElement();
  });
});
