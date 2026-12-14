import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useInteraction } from "@/components/canvas/interaction-provider";
import { ScenarioPanel } from "@/components/canvas/scenario-panel";

import type { CanvasScene } from "@/app/scenes";

const scene: CanvasScene = {
  name: "scenario",
  attempt: { kind: "account", accountId: "story-account" },
  scenarioId: "ingest.write-path",
};

function RateWritten() {
  const rate = useInteraction((state) => state.usdPerCostUnit);

  return <output aria-label="rate">{String(rate)}</output>;
}

const open = () =>
  render(
    <CanvasProviders scene={scene}>
      <RateWritten />
      <ScenarioPanel />
    </CanvasProviders>,
  );

const rateField = () =>
  screen.getByRole("spinbutton", { name: "Dollars per cost unit, per month" });

describe("the dollars per cost unit, in the Objectives panel", () => {
  it("reads a typed comma as a point, whatever the browser locale (A87)", async () => {
    const user = userEvent.setup();
    open();

    await user.type(rateField(), "0,05");
    expect(screen.getByLabelText("rate")).toHaveTextContent("0.05");
    await user.tab();

    expect(rateField()).toHaveValue("0.05");
  });

  it("puts the figure back in the box when a user leaves it with text that is not a number", async () => {
    const user = userEvent.setup();
    open();

    await user.type(rateField(), "0.05");
    await user.keyboard("{Control>}a{/Control}e");
    expect(rateField()).toHaveValue("e");
    await user.tab();

    expect(rateField()).toHaveValue("0.05");
  });
});
