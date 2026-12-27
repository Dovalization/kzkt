import {
  formatCostUnits,
  formatErrorRate,
  formatLatency,
  formatRps,
} from "kzkt/simulation/figure-format";

import type { SolveResult } from "kzkt/simulation/output";

/** What a change does to the whole design: the figures before it and after it. */

type System = SolveResult["system"];

interface Headline {
  p99Ms: number;
  errorRate: number;
  /** Requests per second that actually succeed — `totalRps` net of failures. */
  throughputRps: number;
}

export const readHeadline = (system: System): Headline => ({
  p99Ms: system.p99,
  errorRate: system.errorRate,
  throughputRps: system.totalRps * (1 - system.errorRate),
});

/** The most decimals the served rates are printed with. A drop below that is not one. */
export const SERVED_DECIMAL_COUNT = 2;

/**
 * Whether applying this would leave the system doing LESS work than it does
 * now, which is the one outcome a control labelled "Apply fix" must not present
 * as an improvement.
 *
 * Goodput rather than any single headline, because the headlines disagree by
 * design: adding a timeout is SUPPOSED to lower p99 and raise errors, so
 * "errors went up" fires on every good timeout fix and says nothing. What
 * separates a trade from a regression is whether fewer requests come back at
 * the end of it.
 */
export const servesLess = (before: System, after: System): boolean => {
  const beforeRps = readHeadline(before).throughputRps;
  const afterRps = readHeadline(after).throughputRps;
  return (
    afterRps < beforeRps &&
    afterRps.toFixed(SERVED_DECIMAL_COUNT) !== beforeRps.toFixed(SERVED_DECIMAL_COUNT)
  );
};

/**
 * The served rates before and after, precise enough to show the drop that `servesLess` reads:
 * the compact form when it already tells them apart, otherwise the fewest decimals that do.
 */
const formatServedRates = (beforeRps: number, afterRps: number): readonly [string, string] => {
  const compactBefore = formatRps(beforeRps);
  const compactAfter = formatRps(afterRps);
  const decimals = [0, 1, SERVED_DECIMAL_COUNT].find(
    (count) => beforeRps.toFixed(count) !== afterRps.toFixed(count),
  );
  return compactBefore !== compactAfter || decimals === undefined
    ? [compactBefore, compactAfter]
    : [beforeRps.toFixed(decimals), afterRps.toFixed(decimals)];
};

export const formatServedChange = (beforeRps: number, afterRps: number): string =>
  formatServedRates(beforeRps, afterRps).join(" → ");

export type FigureTone = "better" | "worse" | "neutral";

/** One figure that moves, as it is printed. */
export interface FigureMove {
  label: string;
  before: string;
  after: string;
  tone: FigureTone;
}

/** The share of the messages that the async calls lose, before a change and after it. */
export interface LostMessageShares {
  before: number;
  after: number;
}

/** The figures that move at the precision that they print with. The others are not listed. */
export const listFigureMoves = (
  before: System,
  after: System,
  lostMessages?: LostMessageShares,
): readonly FigureMove[] => {
  const from = readHeadline(before);
  const to = readHeadline(after);
  // A gain that the compact form does not show is none. A drop is always shown, because it is a warning.
  const [servedBefore, servedAfter] = servesLess(before, after)
    ? formatServedRates(from.throughputRps, to.throughputRps)
    : [formatRps(from.throughputRps), formatRps(to.throughputRps)];

  const figures: FigureMove[] = [
    {
      label: "p99",
      before: formatLatency(from.p99Ms),
      after: formatLatency(to.p99Ms),
      tone: to.p99Ms < from.p99Ms ? "better" : "worse",
    },
    {
      label: "Errors",
      before: formatErrorRate(from.errorRate),
      after: formatErrorRate(to.errorRate),
      tone: to.errorRate < from.errorRate ? "better" : "worse",
    },
    ...(lostMessages === undefined
      ? []
      : [
          {
            label: "Messages not delivered",
            before: formatErrorRate(lostMessages.before),
            after: formatErrorRate(lostMessages.after),
            tone:
              lostMessages.after < lostMessages.before ? ("better" as const) : ("worse" as const),
          },
        ]),
    {
      label: "Served",
      before: `${servedBefore} rps`,
      after: `${servedAfter} rps`,
      tone: to.throughputRps > from.throughputRps ? "better" : "worse",
    },
    {
      label: "Cost",
      before: formatCostUnits(before.costUnits),
      after: formatCostUnits(after.costUnits),
      tone: "neutral",
    },
  ];
  return figures.filter((figure) => figure.before !== figure.after);
};
