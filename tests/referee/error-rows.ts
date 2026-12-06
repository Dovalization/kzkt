import { solveOnBoard } from "./board";
import { hasRareCall } from "./regimes";
import { simulate } from "./simulate";

import type { RareCallForm } from "./board";
import type { Regime } from "./regimes";

/**
 * The error of the board against the referee, at the entry of one design: the
 * figures that `docs/reference/MODEL.md` §9 holds, one row for each way the
 * design states its calls.
 */
export interface ErrorRow {
  design: string;
  /** The board's answered rate against the referee's, in percent. */
  answeredPercent: number | undefined;
  /** The board's error rate less the referee's, in percentage points. */
  errorPoints: number | undefined;
  p50Percent: number | undefined;
  p99Percent: number | undefined;
}

export const ERROR_FIGURES = [
  "answeredPercent",
  "errorPoints",
  "p50Percent",
  "p99Percent",
] as const;
export type ErrorFigure = (typeof ERROR_FIGURES)[number];

const RARE_CALL_FORM_NAMES: Record<RareCallForm, string> = {
  fanout: "as a fan-out",
  share: "as a share",
};

const rareCallFormsOf = (regime: Regime): RareCallForm[] =>
  hasRareCall(regime) ? ["fanout", "share"] : ["fanout"];

const rowNameOf = (regime: Regime, form: RareCallForm): string =>
  hasRareCall(regime) ? `${regime.name}, ${RARE_CALL_FORM_NAMES[form]}` : regime.name;

export const errorRowNamesOf = (regime: Regime): string[] =>
  rareCallFormsOf(regime).map((form) => rowNameOf(regime, form));

/** Undefined where the referee measured nothing to compare with. */
const percentDifference = (boardValue: number, refereeValue: number): number | undefined =>
  refereeValue === 0 ? undefined : (boardValue / refereeValue - 1) * 100;

export const measureErrorRows = (regime: Regime, seed: number): ErrorRow[] => {
  const entryId = regime.services[0]?.id ?? "";
  const measured = simulate(regime, seed).get(entryId);
  if (!measured) throw new Error(`${regime.name}: the referee measured no entry`);

  return rareCallFormsOf(regime).map((form) => {
    const state = solveOnBoard(regime, form)[entryId];
    if (!state) throw new Error(`${regime.name}: the board has no entry`);
    const boardAnsweredRps = state.offeredRps * (1 - state.errorRate);
    return {
      design: rowNameOf(regime, form),
      answeredPercent: percentDifference(boardAnsweredRps, measured.answeredRps),
      errorPoints: (state.errorRate - measured.errorRate) * 100,
      p50Percent: percentDifference(state.latencyP50Ms, measured.p50Ms),
      p99Percent: percentDifference(state.latencyMs, measured.p99Ms),
    };
  });
};
