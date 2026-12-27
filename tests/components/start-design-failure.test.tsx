import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/designs/new",
  useSearchParams: () => new URLSearchParams(),
}));

const createDesignWithoutRemoteFrom = vi.hoisted(() => vi.fn());
vi.mock("@/workspace/storage/design-without-remote", () => ({ createDesignWithoutRemoteFrom }));
vi.mock("@/components/designs/taken-names", () => ({ readTakenNames: async () => new Set() }));

import { StartDesign } from "@/components/designs/start-design";

const STORE = { workspaceId: "start-design", addressSegment: "ada" };
const AUTHOR = { name: "Ada", email: "ada@example.com" };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a new design that cannot be created", () => {
  it("says why, and Try again makes it", async () => {
    createDesignWithoutRemoteFrom
      .mockRejectedValueOnce(new DOMException("No space for it.", "QuotaExceededError"))
      .mockResolvedValue({ repositoryId: "local-a", design: "snowy-windmill" });
    render(<StartDesign starterId="checkout.fan-out" store={STORE} author={AUTHOR} />);

    expect(
      await screen.findByRole("heading", { name: "Could not create the design" }),
    ).toBeVisible();
    expect(screen.getByRole("main")).toHaveTextContent("This browser has no space left.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith("/designs/local/ada/snowy-windmill");
    });
    expect(createDesignWithoutRemoteFrom).toHaveBeenCalledTimes(2);
  });
});
