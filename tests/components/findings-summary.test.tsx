import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { FindingsSummary } from "@/components/canvas/findings-summary";
import { createScenarioSeedDesign } from "@/design/new-design";
import { loadScenarioRegistry } from "@/registry/loader";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "@/design/design";

/**
 * The behaviour the gate leans on.
 *
 * `FindingsSummary` returns `null` for an empty list, and that single line is
 * what lets withholding be one change at the provider instead of a mode every
 * surface has to know about. It has been there since the file was written and
 * nothing has ever asserted it — so the gate's "no consumer branches on
 * practice" claim rested on a line a refactor could have taken out.
 */

vi.mock("idb-keyval", () => ({
  get: () => Promise.resolve(undefined),
  set: () => Promise.resolve(),
  del: () => Promise.resolve(),
}));

const SCENARIO_ID = FIXTURE_SCENARIO_ID;

const scenarioOrThrow = () => {
  const scenario = loadScenarioRegistry().get(SCENARIO_ID);
  if (!scenario) throw new Error(`the corpus should carry \`${SCENARIO_ID}\``);
  return scenario;
};

/** The checkout starter with its scenario tag removed — a draft of the same shape. */
const asDraftScene = (): CanvasScene => {
  const scenario = scenarioOrThrow();
  const design: Design = {
    ...createScenarioSeedDesign(() => "design-id", scenario),
    scenarioId: undefined,
  };

  return { name: "design", design: { id: "design-id", design, workload: scenario.workload } };
};

const mount = (scene: CanvasScene) =>
  render(
    <CanvasProviders scene={scene}>
      <FindingsSummary />
    </CanvasProviders>,
  );

describe("the findings summary", () => {
  it("draws nothing when there is nothing to say", () => {
    // A withheld scenario and a clean design are indistinguishable here, which
    // is the point: no consumer learns that a withheld mode exists.
    const { container } = mount({ name: "scenario", scenarioId: SCENARIO_ID });

    expect(container).toBeEmptyDOMElement();
  });

  it("counts what it has when there is something", () => {
    mount(asDraftScene());

    // The badge is an icon, so the count lives in its accessible name — which
    // is the only place a reader who cannot see the severity colour gets it.
    expect(screen.getByRole("button", { name: /^1 finding/i })).toBeInTheDocument();
  });

  it("opens to the finding itself", async () => {
    mount(asDraftScene());

    await userEvent.click(screen.getByRole("button", { name: /^1 finding/i }));

    // The rule's own title from the registry, not a string this app composes —
    // so a summary that lost its connection to the corpus would fail here.
    expect(screen.getByText("Retrying a call that can wait forever")).toBeInTheDocument();
  });
});
