import { describe, expect, it, vi } from "vitest";

/** The address of a design in this browser, read before any store is opened. */

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  notFound: () => {
    throw new Error("not found");
  },
}));

vi.mock("@/app/designs/session-store", () => ({
  requireStoreRoute: vi.fn(() =>
    Promise.resolve({
      store: { workspaceId: "shared" },
      author: { name: "Ada", email: "ada@example.com" },
    }),
  ),
  requireSessionStore: vi.fn(() => Promise.resolve({ kind: "visitor" })),
}));

import LocalDesignPage from "@/app/designs/local/[store]/[...design]/page";

const openDesign = (design: string[]) =>
  LocalDesignPage({ params: Promise.resolve({ store: "public", design }) });

describe("a design address in this browser", () => {
  it("is not found where a part is not a name, as it came or decoded", async () => {
    const refused = [
      [".."],
      ["."],
      ["a", ".."],
      ["..%2Fx"],
      ["a%2Fb"],
      ["a%5Cb"],
      ["a\\b"],
      ["%2E%2E"],
      ["a%00b"],
    ];

    for (const design of refused) {
      await expect(openDesign(design)).rejects.toThrow("not found");
    }
  });

  it("opens the names that designs have, encoded or not", async () => {
    const opened = [
      ["Black%20Friday"],
      ["Black Friday"],
      ["team", "checkout"],
      ["50%25%20off"],
      ["50% off"],
      ["Caf%C3%A9"],
      ["v1.2"],
    ];

    for (const design of opened) {
      await expect(openDesign(design)).resolves.toBeDefined();
    }
  });
});
