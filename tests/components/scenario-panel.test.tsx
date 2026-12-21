import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildSeedDesign } from "kzkt/design/new-design";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { ScenarioPanel } from "@/components/canvas/scenario-panel";

import { FIXTURE_SCENARIO } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";

/**
 * The Objectives panel, which carries three decisions that had comments and no test.
 *
 * Each is the kind a refactor silently reverses: a tick added beside a
 * requirement, a panel that stays readable to a screen reader while clipped to
 * nothing, an SLO row that stops showing what it actually measured.
 */

const mount = (scene: CanvasScene = FIXTURE_SCENARIO) =>
  render(
    <CanvasProviders scene={scene}>
      <ScenarioPanel />
    </CanvasProviders>,
  );

describe("the Objectives panel", () => {
  it("shows nothing at all outside a scenario", () => {
    const { container } = mount({
      name: "design",
      design: { id: "x", design: buildSeedDesign(() => "x") },
    });

    expect(container).toBeEmptyDOMElement();
  });

  it("names the problem and how many objectives are met", () => {
    mount();

    expect(screen.getByText("The checkout that retries itself down")).toBeInTheDocument();
    // Both SLOs pass at 1x — the starter is meant to look fine until you turn
    // the traffic up, which is the whole premise of that scenario.
    expect(screen.getByText("2/2")).toBeInTheDocument();
    expect(screen.getByText("met at 1×")).toBeInTheDocument();
  });

  it("grades each objective against what the solver actually reported", () => {
    mount();

    // Not just "a number is present": p99 is the figure the board shows at 1x,
    // so a row rendering its target instead of its reading would still look
    // plausible.
    expect(screen.getByText("≤ 300ms")).toBeInTheDocument();
    expect(screen.getByText("117ms")).toBeInTheDocument();
  });

  it("says each target in words to a screen reader, and hides the sign from it", () => {
    mount();

    expect(screen.getByText("≤ 300ms")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("at most 300ms")).toHaveClass("sr-only");
    expect(screen.getByText("at most 0.1%")).toHaveClass("sr-only");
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

  it("hides the detail from a user who cannot see it is clipped", async () => {
    /*
     * The panel stays in the DOM while collapsed — that is what gives the
     * height something to animate to — so something has to stop a screen
     * reader announcing a brief nobody has opened.
     *
     * `inert` rather than `aria-hidden`, which this asserted until a story ran
     * axe over it: `aria-hidden` hides the content and leaves every control
     * inside it in the TAB ORDER, so a keyboard user could reach and operate a
     * brief that is invisible and announced as absent. `inert` does both halves
     * and implies `aria-hidden`.
     */
    mount();

    const brief = screen.getByText("Brief").closest("div[inert]");
    expect(brief).not.toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: /the checkout that retries itself down/i }),
    );

    expect(screen.getByText("Brief").closest("div[inert]")).toBeNull();
  });
});
