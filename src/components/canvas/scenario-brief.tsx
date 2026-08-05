"use client";

import type { Scenario } from "@/engine/schema";

interface ScenarioBriefProps {
  scenario: Scenario;
}

/** One component for two surfaces, so the wording cannot drift between them. */
export function ScenarioBrief({ scenario }: ScenarioBriefProps) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted-foreground">{scenario.brief}</p>

      {/* Numbered so a reader can refer back to one by number. */}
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
