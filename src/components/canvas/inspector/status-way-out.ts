import { formatRps } from "kzkt/simulation/figure-format";

import { formatUtilisation } from "@/shared/lib/format";

import type { NodeInstance } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";

interface StatusWayOutInput {
  status: NodeStatus;
  rateLimitRps: NodeInstance["rateLimitRps"];
  /** Where the component starts to shed, as a share. 1 where it does not. */
  shedAbove: number;
}

/**
 * What a status says by itself, where no other node is its cause: the limit that refuses, or that
 * nothing runs. Short, because the line that holds it never wraps.
 */
export const getStatusWayOut = ({
  status,
  rateLimitRps,
  shedAbove,
}: StatusWayOutInput): string | undefined => {
  if (status === "limited") {
    return typeof rateLimitRps === "number"
      ? `refuses above ${formatRps(rateLimitRps)} rps`
      : "refuses above its limits";
  }
  if (status === "shedding" && shedAbove < 1)
    return `refuses above ${formatUtilisation(shedAbove)}`;
  if (status === "down") return "no replicas running";
  return undefined;
};

/** A saturated node with no issue to name is over its capacity, which is the whole of the story. */
export const getQuietWayOut = (status: NodeStatus): string =>
  status === "saturated" ? "over its capacity" : "no issues";
