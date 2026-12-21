import { useState } from "react";

import { type HeadroomRange, TRAFFIC_LADDER } from "kzkt/simulation/traffic-sweep";

import { useDelayedFlag } from "@/components/ui/use-delayed-flag";

import { formatHeadroomRange } from "./headroom-range-words";

/** An update shows only after this long, so a quick one never flickers. */
const UPDATE_DELAY_MS = 150;

const CEILING_FACTOR = TRAFFIC_LADDER[TRAFFIC_LADDER.length - 1] ?? 1;

interface HeadroomReadingInput {
  range: HeadroomRange;
  /** A ladder for the design on screen is not finished yet. */
  isRunning: boolean;
  /** Why it gives way there, under a settled figure. Absent where nothing gives way. */
  settledReason: string | undefined;
}

export interface SettledHeadroomWords {
  figure: string;
  /** The figure as a screen reader says it. */
  spokenFigure: string;
  reason: string | undefined;
}

export interface HeadroomReading {
  /** The update of a run shows: shimmering words, and no figure of the old design. */
  isUpdateShown: boolean;
  /** What the finished solves prove so far. */
  updating: { figure: string; reason: string | undefined };
  /** The last settled figure. It stays through a run shorter than the delay. Absent before the first. */
  settled: SettledHeadroomWords | undefined;
}

/** What every place that states headroom shows, and when: one run, one update, one settled figure. */
export const useHeadroomReading = ({
  range,
  isRunning,
  settledReason,
}: HeadroomReadingInput): HeadroomReading => {
  const words = formatHeadroomRange({
    range,
    isSettled: !isRunning,
    ceilingFactor: CEILING_FACTOR,
  });
  const isUpdateShown = useDelayedFlag(isRunning, UPDATE_DELAY_MS);

  const current: SettledHeadroomWords = {
    figure: words.figure,
    spokenFigure: words.spokenFigure,
    reason: settledReason,
  };
  const [lastSettled, setLastSettled] = useState<SettledHeadroomWords | undefined>(undefined);
  const isSettledChanged =
    !isRunning && (lastSettled?.figure !== current.figure || lastSettled.reason !== current.reason);
  if (isSettledChanged) setLastSettled(current);

  return {
    isUpdateShown,
    updating: { figure: words.figure, reason: words.reason },
    settled: isRunning ? lastSettled : current,
  };
};
