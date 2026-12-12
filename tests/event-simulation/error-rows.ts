import { solveOnBoard } from "./board";
import { hasRareCall, regimeEntries } from "./regimes";
import { simulate } from "./simulate";

import type { RareCallForm } from "./board";
import type { Regime } from "./regimes";

/**
 * The error of the board against the event simulation, at each entry of one design: the
 * figures that `docs/reference/MODEL.md` §9 holds, one row for each entry and
 * each way the design states its calls.
 */
export interface ErrorRow {
  design: string;
  /** The board's answered rate against the event simulation's, in percent. */
  answeredPercent: number | undefined;
  /** The board's error rate less the event simulation's, in percentage points. */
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

const entryIdsOf = (regime: Regime): string[] => regimeEntries(regime).map(([entryId]) => entryId);

const rowNameOf = (regime: Regime, form: RareCallForm, entryId: string): string =>
  [
    regime.name,
    ...(hasRareCall(regime) ? [RARE_CALL_FORM_NAMES[form]] : []),
    ...(regime.entryShares === undefined ? [] : [entryId]),
  ].join(", ");

export const errorRowNamesOf = (regime: Regime): string[] =>
  rareCallFormsOf(regime).flatMap((form) =>
    entryIdsOf(regime).map((entryId) => rowNameOf(regime, form, entryId)),
  );

/** Undefined where the event simulation measured nothing to compare with. */
const percentDifference = (boardValue: number, eventSimulationValue: number): number | undefined =>
  eventSimulationValue === 0 ? undefined : (boardValue / eventSimulationValue - 1) * 100;

export const measureErrorRows = (regime: Regime, seed: number): ErrorRow[] => {
  const measuredById = simulate(regime, seed);

  return rareCallFormsOf(regime).flatMap((form) => {
    const boardById = solveOnBoard(regime, form);
    return entryIdsOf(regime).map((entryId) => {
      const measured = measuredById.get(entryId);
      const state = boardById[entryId];
      if (!measured || !state) throw new Error(`${regime.name}: no figures for ${entryId}`);
      const boardAnsweredRps = state.offeredRps * (1 - state.errorRate);
      return {
        design: rowNameOf(regime, form, entryId),
        answeredPercent: percentDifference(boardAnsweredRps, measured.answeredRps),
        errorPoints: (state.errorRate - measured.errorRate) * 100,
        p50Percent: percentDifference(state.latencyP50Ms, measured.p50Ms),
        p99Percent: percentDifference(state.latencyP99Ms, measured.p99Ms),
      };
    });
  });
};
