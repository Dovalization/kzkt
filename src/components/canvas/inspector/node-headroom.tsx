"use client";

import { STATUS_COLOUR } from "@/shared/lib/colours";

import { useBreakingPointReader } from "../headroom";
import { HeadroomLine } from "../headroom-line";
import { useHeadroom } from "../headroom-provider";

import type { HeadroomRange } from "kzkt/simulation/traffic-sweep";

interface NodeHeadroomProps {
  nodeId: string;
}

const NO_SOLVES_YET: HeadroomRange = { lowerFactor: 0, upperFactor: undefined };

/** How much more traffic this node has in it, and why it stops there. It needs no ask. */
export function NodeHeadroom({ nodeId }: NodeHeadroomProps) {
  const headroom = useHeadroom();
  const readBreakingPoint = useBreakingPointReader();
  const point = headroom.points?.find((candidate) => candidate.nodeId === nodeId);
  const range = headroom.nodeRanges.get(nodeId) ?? NO_SOLVES_YET;
  const reason = point ? readBreakingPoint(point).detail : undefined;
  const tone = point ? STATUS_COLOUR[point.status] : STATUS_COLOUR.healthy;

  return (
    <HeadroomLine range={range} isRunning={headroom.isRunning} settledReason={reason} tone={tone} />
  );
}
