import { render, screen } from "@testing-library/react";
import { createScenarioSeedDesign } from "kzkt/design/new-design";
import { loadScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { IssuesPanel } from "@/components/canvas/issues-panel";

import { FIXTURE_SCENARIO_ID } from "./scenario-fixture";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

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
const asDraftScene = (overrides: Partial<Design> = {}): CanvasScene => {
  const scenario = scenarioOrThrow();
  const design: Design = {
    ...createScenarioSeedDesign(scenario),
    scenarioId: undefined,
    ...overrides,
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
  /*
   * **Reversed 2026-08-25, and the previous behaviour was deliberate.** This
   * test read "says the same thing for a withheld scenario as for a clean
   * design", and its comment made the intent explicit: no consumer learns that
   * a withheld mode exists.
   *
   * The reason it did not survive is the rest of the gate. Withholding was
   * never a blackout — `findings-gate.ts` keeps the objectives grading live and
   * the faces showing utilisation, precisely so "you can see the store is at
   * 320%". A reader already knows something is wrong. Hiding the gate therefore
   * bought no mystery and cost a false sentence: "no rule fired against this
   * design", said to somebody looking at 318% and 0/2 objectives, is read as
   * evidence the ruleset is weak — in the one place the exercise is teaching
   * the opposite.
   */
  it("says issues are hidden, rather than that there are none", () => {
    mount({ name: "scenario", scenarioId: SCENARIO_ID, accountId: "test-account" });

    expect(screen.getByText(/issues are hidden in a scenario/i)).toBeInTheDocument();
    expect(screen.queryByText(/no rule fired/i)).not.toBeInTheDocument();
  });

  it("still says there are none when there genuinely are none", () => {
    // The other half, and the reason this is two tests: one empty list, two
    // meanings, and the panel has to keep telling them apart.
    mount(asDraftScene({ edges: [] }));

    expect(screen.getByText(/nothing to report/i)).toBeInTheDocument();
    expect(screen.queryByText(/issues are hidden/i)).not.toBeInTheDocument();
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
