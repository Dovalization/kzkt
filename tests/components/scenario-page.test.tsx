import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ReactNode } from "react";

/** What the page of one scenario puts in its header, before the board draws. */

vi.mock("@/components/canvas/canvas", () => ({
  Canvas: ({ actions }: { actions?: ReactNode }) => <header>{actions}</header>,
}));
vi.mock("@/components/auth/account-panel", () => ({ AccountPanel: () => null }));

import ScenarioPage from "@/app/scenarios/[id]/page";

const renderPage = async (id: string) => {
  render(await ScenarioPage({ params: Promise.resolve({ id }) }));
};

const NEW_DESIGN = "New design from this starter";

describe("the page of a scenario", () => {
  it("offers a new design from its starter", async () => {
    await renderPage("checkout.fan-out");

    expect(await screen.findByRole("link", { name: NEW_DESIGN })).toHaveAttribute(
      "href",
      "/designs/new?starter=checkout.fan-out",
    );
  });

  it("offers no new design where the scenario has no starter", async () => {
    await renderPage("collab.live-room");

    expect(await screen.findByRole("banner")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: NEW_DESIGN })).toBeNull();
  });
});
