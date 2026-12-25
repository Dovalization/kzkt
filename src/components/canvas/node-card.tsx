"use client";

import { TYPE_ICON } from "@/components/ui/icons";
import { PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { typeIconName } from "@/shared/lib/component-icons";

import { NodeStatusSection } from "./inspector/node-status";
import { useNowCell } from "./inspector/use-health-cells";
import { useNodeStatus } from "./inspector/use-node-status";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { NodeState } from "kzkt/simulation/output";

interface NodeCardBodyProps {
  node: NodeInstance;
  component: ComponentDefinition;
  state: NodeState;
  title: string;
}

/** The name of a figure as plain words: a card has nothing to open. */
const formatFigureName = (label: string): string => label;

/** The card of a link to a node: the top of its inspector, one size down. */
export function NodeCardBody({ node, component, state, title }: NodeCardBodyProps) {
  const { shedAbove, hasCeiling, readings, cellInput } = useNodeStatus(node, component, state);
  const now = useNowCell(cellInput);
  const Icon = TYPE_ICON[typeIconName(component)];

  return (
    <>
      <PanelCardHeader icon={<Icon aria-hidden />} className="[&>svg]:text-canvas-edge">
        <PanelCardTitle className="truncate">{title}</PanelCardTitle>
      </PanelCardHeader>
      <NodeStatusSection
        node={node}
        component={component}
        state={state}
        now={now}
        readings={readings?.all ?? []}
        shedAbove={shedAbove}
        hasCeiling={hasCeiling}
        buildUtilisationName={formatFigureName}
        size="card"
        nameAs="text"
      />
    </>
  );
}
