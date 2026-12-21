"use client";

import { type RefObject } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import { getEdge } from "kzkt/design/lookup";

import { STATUS_COLOUR } from "@/shared/lib/colours";

import { MarkTooltip } from "./hover-panel";
import { useInteraction } from "./interaction-provider";
import { components } from "./registry";
import { useSolution, useSolvedDesign } from "./solution-provider";

interface WaitsOnTooltipProps {
  hostRef: RefObject<HTMLElement | null>;
}

/** The whole name of the node a card waits on, which its "waits on" row cuts to fit. */
export function WaitsOnTooltip({ hostRef }: WaitsOnTooltipProps) {
  const hovered = useInteraction((state) => state.hovered);
  const solution = useSolution();
  const design = useSolvedDesign();

  if (hovered?.kind !== "waitsOn") return null;

  const waitedOnEdgeId = solution.nodes[hovered.nodeId]?.waitedOnEdgeId;
  const waitedOnEdge = waitedOnEdgeId === undefined ? undefined : getEdge(design, waitedOnEdgeId);
  if (!waitedOnEdge) return null;

  const waitedOnNodeId = waitedOnEdge.to.nodeId;
  const name = getNodeDisplayName(waitedOnNodeId, design, components);
  const waitedOnStatus = solution.nodes[waitedOnNodeId]?.status ?? "idle";

  return (
    <MarkTooltip
      hostRef={hostRef}
      screen={hovered.screen}
      tone={STATUS_COLOUR[waitedOnStatus]}
      width="narrow"
      side="bottom"
      align="center"
    >
      <span className="px-3 py-2.5 text-sm">
        Waits on <span className="font-medium">{name}</span>
      </span>
    </MarkTooltip>
  );
}
