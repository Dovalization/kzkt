import { type HeadroomRange, TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";

import { formatFactor } from "@/shared/lib/format";

/** Both bounds of a range that a run still leaves open. */
export type HeadroomBand = { [Bound in keyof HeadroomRange]: number };

export interface HeadroomRangeWords {
  /** The figure or the range: "4.25×", "between 4× and 6×", "past 16×". */
  figure: string;
  /** The figure after the word "Headroom". */
  line: string;
  /** What the finished solves prove. Absent when the range is settled, where the reason is the node's own. */
  reason: string | undefined;
  /** The part of the track that the range still covers. Absent when the range is settled. */
  band: HeadroomBand | undefined;
}

interface HeadroomRangeWordsInput {
  range: HeadroomRange;
  /** `false` while the ladder still runs, where the range is what the finished solves prove. */
  isSettled: boolean;
  /** The top of the ladder, which is where "nothing breaks" stops being a claim. */
  ceilingFactor: number;
}

const readRangeWords = ({
  range,
  isSettled,
  ceilingFactor,
}: HeadroomRangeWordsInput): Omit<HeadroomRangeWords, "line"> => {
  const { lowerFactor, upperFactor } = range;

  if (isSettled) {
    return {
      figure:
        upperFactor === undefined
          ? `past ${formatFactor(ceilingFactor)}`
          : formatFactor(upperFactor),
      reason: undefined,
      band: undefined,
    };
  }

  if (upperFactor === undefined) {
    if (lowerFactor === 0) {
      return {
        figure: "…",
        reason: `Trying traffic up to ${formatFactor(ceilingFactor)}`,
        band: { lowerFactor: 0, upperFactor: ceilingFactor },
      };
    }
    return {
      figure:
        lowerFactor >= ceilingFactor
          ? `past ${formatFactor(ceilingFactor)}`
          : `above ${formatFactor(lowerFactor)}`,
      reason: `Holds at ${formatFactor(lowerFactor)}, still trying higher`,
      band: { lowerFactor: lowerFactor, upperFactor: ceilingFactor },
    };
  }

  if (lowerFactor === 0) {
    return {
      figure: `below ${formatFactor(upperFactor)}`,
      reason: `Not at ${formatFactor(upperFactor)}, still trying lower`,
      band: { lowerFactor: 0, upperFactor: upperFactor },
    };
  }

  const isOneStepApart = upperFactor - lowerFactor <= TRAFFIC_STEP;
  return {
    figure: isOneStepApart
      ? formatFactor(upperFactor)
      : `between ${formatFactor(lowerFactor)} and ${formatFactor(upperFactor)}`,
    reason: `Holds at ${formatFactor(lowerFactor)}, not at ${formatFactor(upperFactor)}`,
    band: { lowerFactor: lowerFactor, upperFactor: upperFactor },
  };
};

/**
 * The words for a headroom range, from the first state of a run to the settled figure.
 *
 * A run only narrows the range, so the words go from a wide claim to a narrow one and never back.
 * The figure of a settled range is the first factor where it fails, as the breaking point is.
 */
export const formatHeadroomRange = (input: HeadroomRangeWordsInput): HeadroomRangeWords => {
  const { figure, reason, band } = readRangeWords(input);
  return { figure, line: `Headroom ${figure}`, reason, band };
};
