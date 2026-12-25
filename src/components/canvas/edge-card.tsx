"use client";

import { getEdgeDisplayName } from "kzkt/design/display-name";

import { TextWithArrows } from "@/components/ui/arrow-to";
import { PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";

import { getCriticalRequestClassLabel, useEdgeReadings } from "./inspector/edge-readings";
import { EdgeStatusSection } from "./inspector/edge-status";
import { components } from "./registry";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";

import type { Edge } from "kzkt/design/design";

interface EdgeCardBodyProps {
  edge: Edge;
}

/** The card of an edge: the top of its inspector, one size down. Its classes are in the inspector. */
export function EdgeCardBody({ edge }: EdgeCardBodyProps) {
  const design = useSolvedDesign();
  const { workload } = useSolveInput();
  const state = useSolution().edges[edge.id];
  const waitedOnForClasses = state && getCriticalRequestClassLabel(state, workload.requestClasses);
  const readings = useEdgeReadings({ edge, state, waitedOnForClasses });
  const title = getEdgeDisplayName(edge.id, design, components, workload.requestClasses);

  return (
    <>
      <PanelCardHeader>
        <PanelCardTitle>
          <TextWithArrows text={title} />
        </PanelCardTitle>
      </PanelCardHeader>
      {state && readings && (
        <EdgeStatusSection
          edge={edge}
          state={state}
          readings={readings}
          size="card"
          nameAs="text"
        />
      )}
    </>
  );
}
