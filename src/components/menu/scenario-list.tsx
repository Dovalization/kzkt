import Link from "next/link";

import { Target } from "lucide-react";

import { sceneHref } from "@/app/scenes";
import { buttonVariants } from "@/components/ui/button";
import { SpokenFigure } from "@/components/ui/spoken-figure";
import { formatSloTarget, SLO_LABEL } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { ScenarioCrests } from "./scenario-crests";

import type { Objective, Scenario } from "kzkt/scenario/scenario";

interface ScenarioListProps {
  scenarios: Scenario[];
}

interface ScenarioRowProps {
  scenario: Scenario;
}

interface ObjectivesLineProps {
  objectives: Objective[];
}

const secondaryButton = cn(buttonVariants({ variant: "outline", size: "sm" }));

/**
 * Every scenario, with two ways in: its starting system as a design of your own, or the
 * scenario itself with its objectives graded as you change it.
 *
 * A scenario with no starter has one way in. Its starting system is the entry node alone, and a
 * design that is one node is not a system to open.
 *
 * Rules between the rows and none around the list, so the surface that holds it chooses the edge.
 */
export function ScenarioList({ scenarios }: ScenarioListProps) {
  return (
    <ul className="flex flex-col divide-y divide-border">
      {scenarios.map((scenario) => (
        <ScenarioRow key={scenario.id} scenario={scenario} />
      ))}
    </ul>
  );
}

function ScenarioRow({ scenario }: ScenarioRowProps) {
  const titleId = `scenario-title-${scenario.id}`;
  const asDesignHref = sceneHref.newDesign(scenario.id);
  const scenarioHref = sceneHref.scenario(scenario.id);
  const hasStarter = scenario.starter !== undefined;

  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span id={titleId} className="text-sm font-medium">
          {scenario.title}
        </span>
        {/* Clamped by the eye only: the whole brief stays in the page for a screen reader. */}
        <span title={scenario.brief} className="line-clamp-2 text-xs text-muted-foreground">
          {scenario.brief}
        </span>
        <ObjectivesLine objectives={scenario.objectives} />
        <ScenarioCrests scenario={scenario} />
      </div>

      <div className="flex shrink-0 gap-2">
        {hasStarter && (
          <Link href={asDesignHref} aria-describedby={titleId} className={secondaryButton}>
            Open as a design
          </Link>
        )}
        <Link href={scenarioHref} aria-describedby={titleId} className={secondaryButton}>
          <Target aria-hidden data-icon="inline-start" />
          Open the scenario
        </Link>
      </div>
    </li>
  );
}

/**
 * Labels in sans, and each comparison with its figure in mono, as `UI.md` §8.1 sets them. The space
 * before the sign is a mono space, so it matches the one after it.
 */
function ObjectivesLine({ objectives }: ObjectivesLineProps) {
  return (
    <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground-subtle">
      {objectives.map((objective, index) => {
        const target = formatSloTarget(objective);

        return (
          <span key={`${objective.metric}-${objective.comparison}`}>
            {index > 0 && <span aria-hidden>· </span>}
            {SLO_LABEL[objective.metric]}
            <span className="font-mono"> </span>
            <SpokenFigure figure={target.figure} spokenFigure={target.spokenFigure} />
          </span>
        );
      })}
    </span>
  );
}
