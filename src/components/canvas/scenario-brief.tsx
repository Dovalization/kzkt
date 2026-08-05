"use client";

import type { Scenario } from "@/engine/schema";

interface ScenarioBriefProps {
  scenario: Scenario;
}

/**
 * The problem, in the scenario's own words.
 *
 * One component for two surfaces — the inspector when nothing is selected, and
 * the traffic bar's popover when something is. A reader should not have to
 * deselect to re-read what they are being asked for, and two copies of the
 * wording is how the two would drift.
 */
export function ScenarioBrief({ scenario }: ScenarioBriefProps) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted-foreground">{scenario.brief}</p>

      {/* Numbered, not bulleted: they are the things being asked for, and a
          reader referring back to one wants to be able to name it. */}
      <ol className="flex list-inside list-decimal flex-col gap-1.5">
        {scenario.requirements.map((requirement) => (
          <li key={requirement} className="text-sm leading-snug text-foreground">
            {requirement}
          </li>
        ))}
      </ol>
    </div>
  );
}
