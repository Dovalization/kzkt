import "fake-indexeddb/auto";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { DesignsTable } from "@/components/workspace/designs-table";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

vi.mock("next/navigation", () => ({
  usePathname: () => "/designs",
  useSearchParams: () => new URLSearchParams(),
}));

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
