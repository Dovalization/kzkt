import { findUnsettledNodes, type Unsettled } from "kzkt/simulation/unsettled-nodes";

import { formatNoEndValue } from "@/board/unsettled-nodes";

import { components } from "../registry";
import { useSolution, useSolveInput } from "../solution-provider";

export interface NoEndValue {
  unsettled: Unsettled;
  /** "No figure: load never settles at Billing and Webhooks." */
  reason: string;
}

/** Whether a node's answers have no end value, because its load never settles or it waits on one. */
export const useNoEndValue = (nodeId: string): NoEndValue | undefined => {
  const solution = useSolution();
  const { design } = useSolveInput();
  const unsettledNodes = findUnsettledNodes(design.edges, solution.findings);
  const unsettled = unsettledNodes.get(nodeId);
  return unsettled && { unsettled, reason: formatNoEndValue(unsettledNodes, design, components) };
};
