import { describe, expect, it, vi } from "vitest";

/** The addresses from before ADR-047, which named a store that is gone. */

const moved = vi.hoisted(() => ({ to: vi.fn<(address: string) => void>() }));

vi.mock("next/navigation", () => ({
  redirect: moved.to,
  notFound: () => {
    throw new Error("not found");
  },
}));

import UnsavedDesignPage from "@/app/designs/unsaved/[name]/page";
import UnsavedDesignsPage from "@/app/designs/unsaved/page";

const openDesign = (name: string) => UnsavedDesignPage({ params: Promise.resolve({ name }) });

describe("an address from before ADR-047", () => {
  it("goes to the same name in the shared store", async () => {
    await openDesign("brave-otter");

    expect(moved.to).toHaveBeenLastCalledWith("/designs/local/public/brave-otter");
  });

  it("goes to the shared store where it names no design", () => {
    UnsavedDesignsPage();

    expect(moved.to).toHaveBeenLastCalledWith("/designs/local/public");
  });

  it("is not found where the name is not one that a design can have", async () => {
    await expect(openDesign("Brave Otter")).rejects.toThrow("not found");
  });
});
