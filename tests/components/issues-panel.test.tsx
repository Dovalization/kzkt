import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { IssuesPanel } from "@/components/canvas/issues-panel";
import { createScenarioSeedDesign } from "@/design/new-design";
import { loadScenarioRegistry } from "@/registry/loader";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "@/design/design";

/**
 * The behaviour the gate leans on, carried over from the popover this replaced.
 *
 * A withheld scenario and a clean design have to be INDISTINGUISHABLE, which is
 * what lets withholding be one change at the provider instead of a mode every
 * surface has to know about. The popover satisfied it by rendering `null`; this
 * panel cannot — a tab that vanishes is a tab you cannot find — so it satisfies
 * it by saying the same sentence in both cases. The property is the same and
 * the mechanism is not, which is exactly why the assertion had to move rather
 * than be deleted with the file.
 */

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
      <IssuesPanel />
    </CanvasProviders>,
  );

describe("the issues panel", () => {
  it("says the same thing for a withheld scenario as for a clean design", () => {
    mount({ name: "scenario", scenarioId: SCENARIO_ID });

    // No consumer learns that a withheld mode exists — the sentence a scenario
    // shows before submit is the sentence a design with nothing wrong shows.
    expect(screen.getByText(/nothing to report/i)).toBeInTheDocument();
  });

  it("names a finding by the rule's own title", () => {
    mount(asDraftScene());

    // From the registry, not a string this app composes — so a panel that lost
    // its connection to the corpus would fail here.
    expect(screen.getByText("Retrying a call that can wait forever")).toBeInTheDocument();
  });

  it("says which rule made the claim", () => {
    mount(asDraftScene());

    // The provenance is the reason the row carries an id at all: a reader can
    // go and read `registry/rules/retry-without-timeout.yaml`.
    expect(screen.getByText("(retry.without-timeout)")).toBeInTheDocument();
  });

  it("files a finding under the subject it is about", () => {
    mount(asDraftScene());

    // `edgeLabel`'s own output — the panel does not compose a name of its own,
    // which is what keeps it saying what the board says.
    expect(screen.getByText(/→/)).toBeInTheDocument();
  });
});
