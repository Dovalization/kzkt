import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccessWindow } from "@/components/git-provider/access-window";

const push = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  usePathname: () => "/designs/github.com/acme/designs/-/orders-and-receipts",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push }),
}));

afterEach(() => {
  push.mockClear();
});

const openWindow = () =>
  render(
    <AccessWindow
      title="Reconnect GitHub"
      gitProvider="github"
      subject={{ kind: "design", name: "orders-and-receipts", detail: "acme/designs" }}
      step={{ kind: "connect", gitProvider: "github", host: "github.com", label: "Reconnect" }}
      note="The connection has expired. Nothing is lost."
    />,
  );

describe("the access window", () => {
  it("names the design it is about, and offers the one step as a link back to this page", () => {
    openWindow();

    const window = screen.getByRole("dialog", { name: "Reconnect GitHub" });
    expect(window).toHaveTextContent("orders-and-receipts");
    expect(screen.getByRole("link", { name: "Reconnect" })).toHaveAttribute(
      "href",
      expect.stringContaining("returnTo=%2Fdesigns%2Fgithub.com%2Facme%2Fdesigns"),
    );
  });

  it.each([
    ["Cancel", async () => userEvent.click(screen.getByRole("button", { name: "Cancel" }))],
    ["X", async () => userEvent.click(screen.getByRole("button", { name: "Close" }))],
    ["Escape", async () => userEvent.keyboard("{Escape}")],
  ])("goes to the start page on %s, because nothing is behind it", async (_way, leave) => {
    openWindow();

    await leave();

    expect(push).toHaveBeenCalledWith("/");
  });
});
