import "fake-indexeddb/auto";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RemoteRepositoryRows } from "@/components/git-provider/remote-repository-rows";
import { Toaster } from "@/components/ui/toast";
import { AppFailure } from "@/shared/errors/app-failure";
import { toOldRepositoryId, toRepositoryId } from "@/workspace/repository";
import { commit } from "@/workspace/storage/history";
import { createBranch, ensureOnBranch } from "@/workspace/storage/refs";
import { writeFile } from "@/workspace/storage/working-tree";

import { asCloned } from "../workspace/as-cloned";

import type { ProviderRepository } from "@/git-provider/port";
import type * as WorkspaceModule from "@/workspace/storage/workspace";

const HELD = { gitProvider: "github", host: "github.com", projectPath: "acme/shared-x" } as const;
const ORIGIN = { ...HELD, projectPath: "acme/designs" } as const;
const OTHER = { ...HELD, projectPath: "acme/shared_x" } as const;
const DESIGN = "checkout.design.yaml";
const AUTHOR = { name: "Ada", email: "ada@example.com" };

// jsdom has no Web Locks, so what the other tab does is said here.
const open = vi.hoisted(() => ({
  design: undefined as string | undefined,
  /** What each look of the window waits for. */
  readDisk: () => Promise.resolve(),
  removeClosedRepository: vi.fn(),
}));
const buildBlocker = (designName: string) => new AppFailure("open-in-another-tab", { designName });
vi.mock("@/workspace/storage/workspace", async (importActual) => ({
  ...(await importActual<typeof WorkspaceModule>()),
  findRemovalBlocker: async () => {
    await open.readDisk();
    return open.design === undefined ? undefined : buildBlocker(open.design);
  },
  removeClosedRepository: open.removeClosedRepository,
}));
afterEach(() => {
  open.design = undefined;
  open.readDisk = () => Promise.resolve();
});

const toSummary = (repository: ProviderRepository["repository"]): ProviderRepository => ({
  repository,
  defaultBranch: "the default branch",
  isPrivate: false,
});

const openTheWindow = async (workspaceId: string) => {
  const store = { workspaceId, addressSegment: "ada" };
  render(
    <>
      <RemoteRepositoryRows store={store} repositories={[toSummary(ORIGIN)]} />
      <Toaster />
    </>,
  );
  const name = `Remove ${ORIGIN.projectPath} from this browser`;
  await userEvent.click(await screen.findByRole("button", { name }));
};

describe("a repository in the list of a connection", () => {
  it("shows the clone of its own address, in whatever folder it is", async () => {
    const store = { workspaceId: "remote-rows-folder", addressSegment: "ada" };
    const files = [{ path: "plan.design.yaml", text: "title: Plan\n" }];
    await asCloned(store.workspaceId, toOldRepositoryId(HELD), "main", files, HELD);
    render(
      <RemoteRepositoryRows store={store} repositories={[toSummary(HELD), toSummary(OTHER)]} />,
    );

    expect(await screen.findAllByText("main")).toHaveLength(1);
    expect(screen.getAllByText("the default branch")).toHaveLength(1);
  });

  it("asks for the name when the other tab made a commit while the window was open", async () => {
    const workspaceId = "remote-rows-commit";
    const id = toRepositoryId(ORIGIN);
    await asCloned(workspaceId, id, "main", [{ path: DESIGN, text: "title: Checkout\n" }]);
    open.design = "checkout";
    await openTheWindow(workspaceId);
    expect(await screen.findByText(/is open in another tab/)).toBeVisible();

    await writeFile(workspaceId, id, DESIGN, "title: A day of work\n");
    await commit(workspaceId, id, "A day of work", AUTHOR);
    open.design = undefined;

    expect(await screen.findByText(/the only copy/, undefined, { timeout: 5000 })).toBeVisible();
    expect(screen.queryByText("This removes the clone only.")).toBeNull();
    expect(screen.getByRole("textbox")).toBeVisible();
    expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
  });

  it("asks for the name when only another branch has a commit that was never sent", async () => {
    const workspaceId = "remote-rows-branch";
    const id = toRepositoryId(ORIGIN);
    await asCloned(workspaceId, id, "main", [{ path: DESIGN, text: "title: Checkout\n" }]);
    await createBranch(workspaceId, id, "sale-prep");
    await writeFile(workspaceId, id, DESIGN, "title: A day of work\n");
    await commit(workspaceId, id, "A day of work", AUTHOR);
    await ensureOnBranch(workspaceId, id, "main");
    await openTheWindow(workspaceId);

    expect(await screen.findByText(/the only copy/)).toBeVisible();
    expect(screen.queryByText("This removes the clone only.")).toBeNull();
    expect(screen.getByRole("textbox")).toBeVisible();
    expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
  });

  it("asks for the name when the look at the disk fails", async () => {
    const workspaceId = "remote-rows-failed-look";
    const id = toRepositoryId(ORIGIN);
    await asCloned(workspaceId, id, "main", [{ path: DESIGN, text: "title: Checkout\n" }]);
    open.readDisk = () => Promise.reject(new Error("This file cannot be read."));
    await openTheWindow(workspaceId);

    expect(await screen.findByText(/the only copy/)).toBeVisible();
    expect(screen.getByRole("textbox")).toBeVisible();
  });

  it("keeps a clone with a design that another tab opened meanwhile, and offers to try again", async () => {
    const workspaceId = "remote-rows-refusal";
    const id = toRepositoryId(ORIGIN);
    await asCloned(workspaceId, id, "main", [{ path: DESIGN, text: "title: Checkout\n" }]);
    const look = { finish: () => {} };
    const firstLook = new Promise<void>((resolve) => {
      look.finish = resolve;
    });
    open.readDisk = () => firstLook;
    await openTheWindow(workspaceId);
    expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
    look.finish();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
    });

    open.removeClosedRepository.mockRejectedValueOnce(buildBlocker("checkout"));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    const tryAgain = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getAllByText("Could not remove the repository")).not.toEqual([]);
    expect(screen.getByText("main")).toBeVisible();

    open.removeClosedRepository.mockResolvedValueOnce(undefined);
    await userEvent.click(tryAgain);
    expect(await screen.findByText("the default branch")).toBeVisible();
    expect(open.removeClosedRepository.mock.calls).toEqual([
      [workspaceId, id],
      [workspaceId, id],
    ]);
  });
});
