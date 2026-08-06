import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { ScenarioLog } from "@/components/canvas/scenario-log";

import type { CanvasScene } from "@/app/scenes";

/**
 * The quest log, which carries three decisions that had comments and no test.
 *
 * Each is the kind a refactor silently reverses: a tick added beside a
 * requirement, a panel that stays readable to a screen reader while clipped to
 * nothing, an SLO row that stops showing what it actually measured.
 */

vi.mock("idb-keyval", () => ({
  get: () => Promise.resolve(undefined),
  set: () => Promise.resolve(),
  del: () => Promise.resolve(),
}));

const SCENARIO: CanvasScene = { name: "scenario", scenarioId: "checkout.fan-out" };

const mount = (scene: CanvasScene = SCENARIO) =>
  render(
    <CanvasProviders scene={scene}>
      <ScenarioLog />
    </CanvasProviders>,
  );

describe("the quest log", () => {
  it("shows nothing at all outside a scenario", () => {
    const { container } = mount({ name: "draft" });

    expect(container).toBeEmptyDOMElement();
  });

  it("names the problem and how many objectives are met", () => {
    mount();

    expect(screen.getByText("The checkout that retries itself down")).toBeInTheDocument();
    // Both SLOs pass at 1x — the starter is meant to look fine until you turn
    // the traffic up, which is the whole premise of that scenario.
    expect(screen.getByText("2/2")).toBeInTheDocument();
  });

  it("grades each objective against what the solver actually reported", () => {
    mount();

    // Not just "a number is present": p99 is the figure the board shows at 1x,
    // so a row rendering its target instead of its reading would still look
    // plausible.
    expect(screen.getByText("≤ 300ms")).toBeInTheDocument();
    expect(screen.getByText("86.6ms")).toBeInTheDocument();
  });

  it("gives requirements no tick, because nothing can check prose", () => {
    mount();

    const requirement = screen.getByText(
      "Checkout stays available when the store is under pressure",
    );
    const row = requirement.closest("li");
    if (!row) throw new Error("a requirement should render as a list item");

    // The objectives get ✓ or ✗ marks; the requirements deliberately get none.
    // A mark there would be the tool claiming to grade what it cannot read.
    expect(within(row).queryByRole("img")).toBeNull();
    expect(row.querySelector("svg")).toBeNull();
  });

  it("hides the detail from a reader who cannot see it is clipped", async () => {
    // The panel stays in the DOM while collapsed — that is what gives the
    // height something to animate to — so `aria-hidden` is the only thing
    // stopping a screen reader announcing a brief nobody has opened.
    mount();

    const brief = screen.getByText("Brief").closest("[aria-hidden]");
    expect(brief).toHaveAttribute("aria-hidden", "true");

    await userEvent.click(
      screen.getByRole("button", { name: /the checkout that retries itself down/i }),
    );

    expect(screen.getByText("Brief").closest("[aria-hidden]")).toHaveAttribute(
      "aria-hidden",
      "false",
    );
  });
});
