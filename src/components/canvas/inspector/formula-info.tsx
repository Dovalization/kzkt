"use client";

import { InfoPopover } from "@/components/ui/info-hint";

import { Formula } from "./formula";

interface FormulaInfoProps {
  /** What the formula works out. It names the button: "Formula for utilisation". */
  subject: string;
  formula: Omit<Parameters<typeof Formula>[0], "onSelectEdge">;
}

/**
 * The ⓘ beside a figure that has a formula, and the popover that holds it.
 *
 * Pressing an edge in it selects the edge and closes it. It opens to the left, over the board, clear
 * of the inspector, which is docked on the right.
 */
export function FormulaInfo({ subject, formula }: FormulaInfoProps) {
  return (
    <InfoPopover
      buttonLabel={subject}
      popoverLabel="Formula"
      side="left"
      sideOffset={12}
      anchorSelector="[data-slot=sidebar-container]"
      popoverClassName="w-96 max-w-[90vw] text-sm text-popover-foreground"
    >
      {(close) => <Formula {...formula} onSelectEdge={close} />}
    </InfoPopover>
  );
}
