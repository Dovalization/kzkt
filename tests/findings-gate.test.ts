import { buildScenarioStarterDesign, buildSeedDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { shouldWithholdFindings } from "kzkt/scenario/findings-gate";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";

/**
 * The gate, tested where it can be: on the predicate rather than on the tree.
 *
 * `FindingsProvider` is four lines of React around this function, and nothing
 * in this repo renders a component under test — so the useful move was to make
 * the decision a pure function instead of an expression buried in a `useMemo`.
 * What is left untested is that the provider calls it, which is the part a
 * reader can check by looking.
 */

describe("withholding findings", () => {
  it("withholds from a scenario", () => {
    const scenario = buildScenarioRegistry().get("checkout.fan-out");
    if (!scenario) throw new Error("the corpus should carry `checkout.fan-out`");

    expect(shouldWithholdFindings(buildScenarioStarterDesign(scenario), false)).toBe(true);
  });

  it("withholds from every scenario in the corpus, since practice is not a mode", () => {
    // The decision recorded at the phase gate: one route, one behaviour. A
    // scenario that opted out would make the exercise a setting.
    [...buildScenarioRegistry().values()].forEach((scenario) =>
      expect(shouldWithholdFindings(buildScenarioStarterDesign(scenario), false)).toBe(true),
    );
  });

  it("says nothing about a draft", () => {
    expect(
      shouldWithholdFindings(
        buildSeedDesign(() => "id"),
        false,
      ),
    ).toBe(false);
  });

  it("keys on the scenario, not on the shape of the design", () => {
    // The same nodes and edges, opened as a draft, show everything. Without
    // this the gate could be read as being about complexity or about starters,
    // and a design copied out of a scenario would stay silent forever.
    const scenario = buildScenarioRegistry().get("checkout.fan-out");
    if (!scenario) throw new Error("the corpus should carry `checkout.fan-out`");

    const asScenario = buildScenarioStarterDesign(scenario);
    const asDraft: Design = { ...asScenario, scenarioId: undefined };

    expect(shouldWithholdFindings(asScenario, false)).toBe(true);
    expect(shouldWithholdFindings(asDraft, false)).toBe(false);
  });
});
