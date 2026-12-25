"use client";

import { SOFT_FIGURE_ICON } from "@/components/ui/icons";
import { InfoPopover } from "@/components/ui/info-hint";
import {
  PanelCard,
  PanelCardBody,
  PanelCardFigure,
  PanelCardFooter,
  PanelCardHeader,
  PanelCardTitle,
} from "@/components/ui/panel";

import { placeBesideTheInspector } from "./beside-the-inspector";
import { buildFormulaCaveat, FormulaBlock, WhereItCameFrom } from "./formula";
import { formatResult } from "./formula-numbers";

import type { ResultUnit } from "./formula-numbers";
import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Derivation } from "kzkt/simulation/output";
import type { ReactElement, ReactNode } from "react";

interface FormulaInfoProps {
  /** What the formula works out. It names the button: "Formula for utilisation". */
  subject: string;
  /** The figure's name, dotted, in the place of the ⓘ, and the title of the panel. */
  label: string;
  /** The mark that the board gives the figure, at the left of the title bar. */
  icon?: ReactElement | undefined;
  /** What follows the formula in the same panel, as the rates that it was worked out from. */
  after?: ReactNode;
  derivation: Derivation;
  resultUnit: ResultUnit;
  component: ComponentDefinition;
  statedParams?: NodeInstance["params"] | undefined;
}

/**
 * The dotted name of a figure that has a formula, and the panel that it opens: the figure, its
 * formula, the rates it rests on, and the edges they came from.
 *
 * Pressing an edge in it selects the edge and closes it. It opens to the left, over the board, clear
 * of the inspector, which is docked on the right.
 */
export function FormulaInfo({
  subject,
  label,
  icon,
  after,
  derivation,
  resultUnit,
  component,
  statedParams,
}: FormulaInfoProps) {
  const result = formatResult(derivation.result, resultUnit);
  const caveat = buildFormulaCaveat(derivation, component, statedParams);

  return (
    <InfoPopover
      label={label}
      buttonLabel={subject}
      popoverLabel="Formula"
      place={placeBesideTheInspector}
      popoverClassName="w-auto max-w-[90vw] gap-0 bg-transparent p-0 shadow-none ring-0"
    >
      {(close) => (
        <PanelCard data-slot="formula-panel">
          <PanelCardHeader {...(icon && { icon })}>
            <PanelCardTitle>{label}</PanelCardTitle>
            <PanelCardFigure>{result}</PanelCardFigure>
          </PanelCardHeader>
          <PanelCardBody>
            <FormulaBlock derivation={derivation} resultUnit={resultUnit} />
          </PanelCardBody>
          {after && <PanelCardBody className="border-t border-border">{after}</PanelCardBody>}
          <WhereItCameFrom derivation={derivation} onSelectEdge={close} />
          {caveat && (
            <PanelCardFooter icon={<SOFT_FIGURE_ICON aria-hidden />}>{caveat}</PanelCardFooter>
          )}
        </PanelCard>
      )}
    </InfoPopover>
  );
}
