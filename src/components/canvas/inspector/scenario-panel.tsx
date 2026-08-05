"use client";

import { DifficultyBadge } from "@/components/scenarios/difficulty-badge";

import { ScenarioBrief } from "../scenario-brief";
import { useScenario } from "../solution-provider";

/** The problem, first — it is what everything below it is answering. */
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
