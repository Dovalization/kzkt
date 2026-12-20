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

/**
 * The tag of a run of pins: "4.25× · Order ledger", or for pins at one factor the names after the
 * one factor, and for pins at different factors each name after its own. At most two entries, then
 * "+N more". The full list is in Details and in the label of each pin.
 */
export const buildPinTag = (
  group: readonly BreakingPoint[],
  readName: (point: BreakingPoint) => string,
): string => {
  const [first] = group;
  if (first === undefined) return "";

  const shown = group.slice(0, TAG_ENTRY_LIMIT);
  const hidden = group.length - shown.length;
  const more = hidden > 0 ? ` +${String(hidden)} more` : "";
  const isOneFactor = group.every((point) => point.atTrafficFactor === first.atTrafficFactor);
  if (isOneFactor) {
    return `${formatFactor(first.atTrafficFactor)} · ${shown.map(readName).join(", ")}${more}`;
  }

  return `${shown.map((point) => `${formatFactor(point.atTrafficFactor)} ${readName(point)}`).join(", ")}${more}`;
};
