import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StoreIcon, StoreName } from "@/components/workspace/store-icon";
import { SHARED_STORE, toAccountStore } from "@/workspace/local-store";

/**
 * One icon per store, wherever a store is named. HardDrive is not one of them:
 * it keeps its one meaning, "local only, no remote".
 */
describe("the store icon", () => {
  it("is a folder for Shared in this browser", () => {
    const { container } = render(<StoreIcon store={SHARED_STORE} />);

    expect(container.querySelector("svg")).toHaveClass("lucide-folder");
  });

  it("is a locked folder for My local designs", () => {
    const store = toAccountStore({ accountId: "12345", login: "someone" });
    const { container } = render(<StoreIcon store={store} />);

    expect(container.querySelector("svg")).toHaveClass("lucide-folder-lock");
  });

  it("is hidden from a screen reader, which hears the store's name beside it", () => {
    const { container } = render(<StoreIcon store={SHARED_STORE} />);

    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("stands before the store's name", () => {
    render(<StoreName store={SHARED_STORE} iconClassName="size-4" />);

    const name = screen.getByText("Shared in this browser");
    expect(name.querySelector("svg")).toHaveClass("lucide-folder");
  });
});
