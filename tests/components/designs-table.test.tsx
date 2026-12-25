import "fake-indexeddb/auto";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Toaster } from "@/components/ui/toast";
import { DesignsTable } from "@/components/workspace/designs-table";
import { AppFailure } from "@/shared/errors/app-failure";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type * as WorkspaceModule from "@/workspace/storage/workspace";

vi.mock("next/navigation", () => ({
  usePathname: () => "/designs",
  useSearchParams: () => new URLSearchParams(),
}));

const open = vi.hoisted(() => ({
  design: undefined as string | undefined,
  removeClosedRepository: vi.fn(),
}));
const buildBlocker = (designName: string) => new AppFailure("open-in-another-tab", { designName });
vi.mock("@/workspace/storage/workspace", async (importActual) => ({
  ...(await importActual<typeof WorkspaceModule>()),
  findRemovalBlocker: () =>
    Promise.resolve(open.design === undefined ? undefined : buildBlocker(open.design)),
  removeClosedRepository: open.removeClosedRepository,
}));

describe("the window that asks before a design is removed", () => {
  it("names a design that is open in another tab, until it is closed there", async () => {
    const store = { workspaceId: "designs-table-open", addressSegment: "ada" };
    await initRepository(store.workspaceId, "local-a");
    await writeFile(store.workspaceId, "local-a", "checkout.design.yaml", "title: Checkout\n");
    open.design = "checkout";
    render(<DesignsTable stores={[store]} />);
    await userEvent.click(await screen.findByRole("button", { name: /^Remove checkout/ }));

    const words =
      "A design called checkout is open in another tab. Close it there, then try again.";
    expect(await screen.findByText(words)).toBeVisible();
    await userEvent.type(screen.getByRole("textbox"), "checkout");
    expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();

    open.design = undefined;
    expect(await screen.findByText(/the only copy/, undefined, { timeout: 5000 })).toBeVisible();
    expect(screen.queryByText(words)).toBeNull();
    expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
  });

  it("keeps the row of a design that another tab opened meanwhile, and offers to try again", async () => {
    const store = { workspaceId: "designs-table-refusal", addressSegment: "ada" };
    await initRepository(store.workspaceId, "local-a");
    await writeFile(store.workspaceId, "local-a", "checkout.design.yaml", "title: Checkout\n");
    const removal = { refuse: () => {} };
    open.removeClosedRepository.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        removal.refuse = () => {
          reject(buildBlocker("checkout"));
        };
      }),
    );
    render(
      <>
        <DesignsTable stores={[store]} />
        <Toaster />
      </>,
    );
    await userEvent.click(await screen.findByRole("button", { name: /^Remove checkout/ }));
    await userEvent.type(await screen.findByRole("textbox"), "checkout");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
    });
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));

    expect(await screen.findByText("Removing…")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Remove checkout/ })).toBeNull();
    removal.refuse();
    const tryAgain = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getAllByText(/is open in another tab/)).not.toEqual([]);
    expect(screen.queryByText("Removing…")).toBeNull();
    expect(screen.getByRole("button", { name: /^Remove checkout/ })).toBeInTheDocument();

    open.removeClosedRepository.mockResolvedValueOnce(undefined);
    await userEvent.click(tryAgain);
    expect(open.removeClosedRepository.mock.calls).toEqual([
      [store.workspaceId, "local-a"],
      [store.workspaceId, "local-a"],
    ]);
  });
});

describe("a list of designs that cannot be read", () => {
  it("says so in place of an empty list, and reads again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = { workspaceId: "designs-table-refused", addressSegment: "ada" };
    await initRepository(store.workspaceId, "local-a");
    await writeFile(store.workspaceId, "local-a", "checkout.design.yaml", "title: Checkout\n");
    const disk = getWorkspaceFilesystem(store.workspaceId).promises;
    const refusal = vi
      .spyOn(disk, "readdir")
      .mockRejectedValue(new DOMException("There is no space.", "QuotaExceededError"));
    render(<DesignsTable stores={[store]} />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not list the designsThis browser has no space left.",
    );
    expect(screen.queryByText("No designs here yet.")).toBeNull();

    refusal.mockRestore();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("link", { name: /checkout/i })).toBeVisible();
  });
});
