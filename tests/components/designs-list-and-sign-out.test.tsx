import "fake-indexeddb/auto";

import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppFailure } from "@/shared/errors/app-failure";

vi.mock("next/navigation", () => ({
  usePathname: () => "/designs",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/auth/open-menu-fresh", () => ({ openMenuFresh: () => undefined }));

/** A page with one design. A page leaves once, so each test has its own copy of the modules. */
const openPage = async (workspaceId: string) => {
  vi.resetModules();
  const { DesignsTable } = await import("@/components/workspace/designs-table");
  const { openMenuAfterSignOut } = await import("@/components/auth/open-menu-after-sign-out");
  const { getWorkspaceFilesystem } = await import("@/workspace/storage/filesystem");
  const { initRepository, writeFile } = await import("@/workspace/storage/working-tree");

  await initRepository(workspaceId, "local-a");
  await writeFile(workspaceId, "local-a", "checkout.design.yaml", "title: Checkout\n");
  const disk = getWorkspaceFilesystem(workspaceId).promises;
  const table = <DesignsTable stores={[{ workspaceId, addressSegment: "ada" }]} />;
  return { disk, table, openMenuAfterSignOut };
};

/** Holds each read of a `HEAD` file until the test refuses it. */
const holdHeadReads = (disk: Awaited<ReturnType<typeof openPage>>["disk"]) => {
  const readFile = disk.readFile.bind(disk);
  const held: { refuse: (reason: Error) => void } = { refuse: () => undefined };
  const refusal = new Promise<never>((_resolve, reject) => {
    held.refuse = reject;
  });
  const reads = vi
    .spyOn(disk, "readFile")
    .mockImplementation((path, options) =>
      String(path).endsWith("/HEAD") ? refusal : readFile(path, options),
    );
  const hasAskedForHead = () => reads.mock.calls.some(([path]) => String(path).endsWith("/HEAD"));
  return { hasAskedForHead, refuse: (reason: Error) => held.refuse(reason) };
};

afterEach(() => {
  vi.restoreAllMocks();
  document.querySelectorAll("[data-slot=page-cover]").forEach((cover) => {
    cover.remove();
  });
});

describe("the list of designs and a sign-out", () => {
  it("reports a repository that has no HEAD while the page stays", async () => {
    const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { disk, table } = await openPage("list-with-no-head");
    await disk.unlink("/local-a/.git/HEAD");

    render(table);

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not list the designs");
    expect(reported).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Could not find HEAD." }),
    );
  });

  it("drops a read that the sign-out cuts off, with no failed state and no line", async () => {
    const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { disk, table, openMenuAfterSignOut } = await openPage("list-under-way");
    const headReads = holdHeadReads(disk);
    render(table);
    await vi.waitFor(() => {
      expect(headReads.hasAskedForHead()).toBe(true);
    });

    await act(async () => {
      await openMenuAfterSignOut();
      // What the storage answers once the key is gone. The git library reads it as a missing HEAD.
      headReads.refuse(new AppFailure("signed-out"));
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    expect(reported).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
