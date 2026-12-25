"use client";

import { CellTrigger } from "./health-card";
import { SettingGroup } from "./setting-line";

import type { HealthCellKind, HealthCellWords } from "./health-card";

interface ResilienceSectionProps {
  /** The cells that look ahead: what more traffic does, and what a stop takes with it. */
  cells: readonly HealthCellWords[];
}

const ROW_LABEL: Record<HealthCellKind, string> = {
  now: "Now",
  headroom: "If traffic grows",
  dies: "If it goes down",
};

/** The visible words first, so that a name that a user says aloud finds the row. */
const buildRowName = (cell: HealthCellWords): string => {
  const spoken = cell.spokenAnswer ?? (typeof cell.answer === "string" ? cell.answer : undefined);
  const label = ROW_LABEL[cell.kind];
  return spoken === undefined ? label : `${label}: ${spoken}`;
};

/** What happens to the node later, each row with its answer and a panel that says why. */
export function ResilienceSection({ cells }: ResilienceSectionProps) {
  return (
    <SettingGroup heading="Resilience">
      <div data-slot="resilience" className="-my-1 flex flex-col">
        {cells.map((cell) => {
          const rowName = buildRowName(cell);
          return (
            <CellTrigger
              key={cell.kind}
              cell={cell}
              name={rowName}
              title={ROW_LABEL[cell.kind]}
              className="flex h-8 items-center justify-between gap-3 rounded-sm text-sm"
            >
              <span className="shrink-0 text-muted-foreground">{ROW_LABEL[cell.kind]}</span>
              <span className="min-w-0 truncate text-foreground">{cell.answer}</span>
            </CellTrigger>
          );
        })}
      </div>
    </SettingGroup>
  );
}
