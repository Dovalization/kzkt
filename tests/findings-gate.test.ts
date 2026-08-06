import { describe, expect, it } from "vitest";

import { createScenarioSeedDesign, createSeedDesign } from "@/design/new-design";
import { loadScenarioRegistry } from "@/registry/loader";
import { shouldWithholdFindings } from "@/scenario/findings-gate";

import type { Design } from "@/design/design";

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
    const scenario = loadScenarioRegistry().get("checkout.fan-out");
    if (!scenario) throw new Error("the corpus should carry `checkout.fan-out`");

    expect(
      shouldWithholdFindings(
        createScenarioSeedDesign(() => "id", scenario),
        false,
      ),
    ).toBe(true);
  });

  it("withholds from every scenario in the corpus, since practice is not a mode", () => {
    // The decision recorded at the phase gate: one route, one behaviour. A
    // scenario that opted out would make the exercise a setting.
    [...loadScenarioRegistry().values()].forEach((scenario) =>
      expect(
        shouldWithholdFindings(
          createScenarioSeedDesign(() => "id", scenario),
          false,
        ),
      ).toBe(true),
    );
  });

  it("says nothing about a draft", () => {
    expect(
      shouldWithholdFindings(
        createSeedDesign(() => "id"),
        false,
      ),
    ).toBe(false);
  });

  it("keys on the scenario, not on the shape of the design", () => {
    // The same nodes and edges, opened as a draft, show everything. Without
    // this the gate could be read as being about complexity or about starters,
    // and a design copied out of a scenario would stay silent forever.
    const scenario = loadScenarioRegistry().get("checkout.fan-out");
    if (!scenario) throw new Error("the corpus should carry `checkout.fan-out`");

    const asScenario = createScenarioSeedDesign(() => "id", scenario);
    const asDraft: Design = { ...asScenario, scenarioId: undefined };

    expect(shouldWithholdFindings(asScenario, false)).toBe(true);
    expect(shouldWithholdFindings(asDraft, false)).toBe(false);
  });
});
