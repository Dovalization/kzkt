"use client";

import { InfoPopover } from "@/components/ui/info-hint";

import { Formula } from "./formula";

import type { ReactNode } from "react";

interface FormulaInfoProps {
  /** What the formula works out. It names the button: "Formula for utilisation". */
  subject: string;
  /** The figure's name, dotted, in the place of the ⓘ. */
  label?: string;
  /** What follows the formula in the same panel, as the rates that it was worked out from. */
  after?: ReactNode;
  formula: Omit<Parameters<typeof Formula>[0], "onSelectEdge">;
}

/**
 * The ⓘ beside a figure that has a formula, and the popover that holds it.
 *
 * Pressing an edge in it selects the edge and closes it. It opens to the left, over the board, clear
 * of the inspector, which is docked on the right.
 */
export function FormulaInfo({ subject, label, after, formula }: FormulaInfoProps) {
  return (
    <InfoPopover
      label={label}
      buttonLabel={subject}
      popoverLabel="Formula"
      side="left"
      sideOffset={12}
      anchorSelector="[data-slot=sidebar-container]"
      popoverClassName="w-96 max-w-[90vw] text-sm text-popover-foreground"
    >
      {(close) => (
        <>
          <Formula {...formula} onSelectEdge={close} />
          {after && <div className="border-t border-border p-3">{after}</div>}
        </>
      )}
    </InfoPopover>
  );
}
