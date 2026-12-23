// Each starter as shipped, at each traffic level from 0.01× to 24× in steps of 0.01. Nothing
// asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/model-trust/starter-levels.ts
//
// It gives the levels where a starter does not settle, as bands, and how many of them are
// positions of the traffic slider. The slider takes 64 positions, and the sign-off harness of
// `concurrency-ceiling/` solves 9 of them. Run this on a prototype before its sign-off.
// `tests/scenario/scenario-solve.test.ts` guards the positions of the slider.
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { isConverged } from "kzkt/simulation/output";
import { solve } from "kzkt/simulation/solver/solve";
import { TRAFFIC_LADDER, TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";

const LEVELS_PER_UNIT = 100;
const HIGHEST_LEVEL = 24;

const components = buildComponentRegistry();
const levels = Array.from(
  { length: HIGHEST_LEVEL * LEVELS_PER_UNIT },
  (_, index) => (index + 1) / LEVELS_PER_UNIT,
);
const sliderTop = Math.max(...TRAFFIC_LADDER);
const isSliderPosition = (level: number): boolean =>
  level <= sliderTop && Number.isInteger(level / TRAFFIC_STEP);

const toBands = (unsettled: readonly number[]): (readonly [number, number])[] =>
  unsettled.reduce<(readonly [number, number])[]>((bands, level) => {
    const last = bands.at(-1);
    return last && level - last[1] < 1.5 / LEVELS_PER_UNIT
      ? [...bands.slice(0, -1), [last[0], level]]
      : [...bands, [level, level]];
  }, []);

[...buildScenarioRegistry().values()].forEach((scenario) => {
  const design = buildScenarioStarterDesign(scenario);
  const unsettled = levels.filter(
    (trafficFactor) =>
      !isConverged(
        solve(
          { design, workload: scenario.workload, registryVersion: "probe", trafficFactor },
          { components },
        ),
      ),
  );
  const bands = toBands(unsettled)
    .map(([from, to]) =>
      from === to ? `${from.toFixed(2)}×` : `${from.toFixed(2)}× to ${to.toFixed(2)}×`,
    )
    .join(", ");
  console.log(
    `${scenario.id.padEnd(18)} ${String(unsettled.length).padStart(4)} of ${String(levels.length)} levels do not settle, ${String(unsettled.filter(isSliderPosition).length)} on the slider${bands ? `: ${bands}` : ""}`,
  );
});
