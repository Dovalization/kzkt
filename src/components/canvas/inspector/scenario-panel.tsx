"use client";

import { DifficultyBadge } from "@/components/scenarios/difficulty-badge";

import { ScenarioBrief } from "../scenario-brief";
import { useScenario } from "../solution-provider";

/**
 * The problem statement, first in the inspector when nothing is selected.
 *
 * First rather than under the workload, because it is what the rest of the
 * panel is in service of — the traffic below it is the scenario's claim about
 * the load, and the numbers are how you are doing against this.
 *
 * Nothing renders without a scenario, so a draft's inspector is unchanged.
 */
export function ScenarioPanel() {
  const scenario = useScenario();
  if (!scenario) return null;

  return (
    <section className="flex flex-col gap-3 p-4">
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm tracking-wide text-muted-foreground uppercase">Problem</h3>
        <DifficultyBadge difficulty={scenario.difficulty} />
      </div>

      <h4 className="text-base text-foreground">{scenario.title}</h4>
      <ScenarioBrief scenario={scenario} />
    </section>
  );
}
