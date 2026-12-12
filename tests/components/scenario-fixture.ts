import { buildScenarioRegistry } from "kzkt/registry/loader";

import type { CanvasScene } from "@/app/scenes";

/**
 * The scenario the component tests mount, guarded at import.
 *
 * `CLAUDE.md` prefers editing `registry/` over inventing fixtures — it is the
 * corpus, and `registry-corpus` guards it — so these tests drive a real
 * scenario rather than a synthetic one. The cost is that removing it from the
 * corpus breaks them, and the failure has to say so.
 *
 * Without this it did not. `ScenarioPanel` renders `null` for an id it cannot
 * resolve, which is correct behaviour and makes the test report "Unable to find
 * an element with the text: Brief" — a missing panel, when the truth is a
 * missing scenario. Throwing here names the cause once, at import, for every
 * file that mounts one.
 *
 * `checkout.fan-out` specifically: it is the only scenario that ships a finding
 * in its starter, so it is the only one that can show the gate withholding
 * something and then handing it over.
 */
export const FIXTURE_SCENARIO_ID = "checkout.fan-out";

if (!buildScenarioRegistry().has(FIXTURE_SCENARIO_ID)) {
  throw new Error(
    `The component tests mount \`${FIXTURE_SCENARIO_ID}\` and the corpus no longer carries it. ` +
      `Either restore the scenario or point these tests at another one that ships a finding in its starter.`,
  );
}

export const FIXTURE_SCENARIO: CanvasScene = {
  name: "scenario",
  attempt: { kind: "account", accountId: "story-account" },
  scenarioId: FIXTURE_SCENARIO_ID,
};
