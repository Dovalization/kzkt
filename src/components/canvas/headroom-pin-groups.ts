import { TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";

import { formatFactor } from "@/shared/lib/format";

import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

/** Two pins this close or closer share a tag and a panel: two steps of the slider. */
const PIN_GROUP_STEP_COUNT = 2;

/** How many entries a tag names before it says how many more there are. */
const TAG_ENTRY_LIMIT = 2;

/**
 * The breaking points in runs along the track, nearest first. A point joins the run when it is
 * within the gap of the last one in it, so a chain of close points is one run. A tie is a gap of
 * zero.
 */
export const buildPinGroups = (
  points: readonly BreakingPoint[],
  gap: number = PIN_GROUP_STEP_COUNT * TRAFFIC_STEP,
): BreakingPoint[][] =>
  [...points]
    .sort((left, right) => left.atTrafficFactor - right.atTrafficFactor)
    .reduce<BreakingPoint[][]>((groups, point) => {
      const lastGroup = groups.at(-1);
      const lastPoint = lastGroup?.at(-1);
      const isNear =
        lastPoint !== undefined && point.atTrafficFactor - lastPoint.atTrafficFactor <= gap;
      if (lastGroup === undefined || !isNear) return [...groups, [point]];

      return [...groups.slice(0, -1), [...lastGroup, point]];
    }, []);

export interface PinTagEntry {
  nodeId: string;
  name: string;
  /** Its own factor, where the pins of the run do not share one. */
  factor?: string | undefined;
}

export interface PinTag {
  /** The one factor of the run, where its pins share it. */
  sharedFactor: string | undefined;
  entries: PinTagEntry[];
  /** How many of the run the tag does not name. */
  hiddenCount: number;
}

/**
 * The tag of a run of pins: the factor, then each node. Where the pins stand at different factors,
 * each node has its own. At most two nodes, then a count of the rest; the panel of the pin and
 * Details have the full list.
 */
export const buildPinTag = (
  group: readonly BreakingPoint[],
  readName: (point: BreakingPoint) => string,
): PinTag => {
  const [first] = group;
  const isOneFactor = group.every((point) => point.atTrafficFactor === first?.atTrafficFactor);
  const shared = first !== undefined && isOneFactor ? first.atTrafficFactor : undefined;
  const shown = group.slice(0, TAG_ENTRY_LIMIT);
  const entries = shown.map((point) => ({
    nodeId: point.nodeId,
    name: readName(point),
    factor: isOneFactor ? undefined : formatFactor(point.atTrafficFactor),
  }));
  const sharedFactor = shared === undefined ? undefined : formatFactor(shared);

  return { sharedFactor, entries, hiddenCount: group.length - shown.length };
};
