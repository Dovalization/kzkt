import type { Derivation, EdgeDerivations, EdgeErrorBreakdown } from "kzkt/simulation/output";

/** The factors of one request class's calls on an edge, before they are multiplied out. */
export interface CarriesFacts {
  servedRps: number;
  forwardedShare: number;
  fanout: number;
  trafficShare: number;
  breakerOpenShare: number;
}

/**
 * What the caller's p99 wait on an edge was computed from. `closed` is the target's own quantile,
 * cut at the timeout. `inputs` is a wait that has no closed form: the retry mixture, which the
 * solver inverts numerically, or a breaker that refuses more than the level asks for.
 */
export type CallerWaitFacts =
  | { form: "closed"; networkMs: number; targetWaitMs: number; timeoutMs: number | undefined }
  | {
      form: "inputs";
      targetP50Ms: number;
      targetP99Ms: number;
      /** The share of one attempt that fails. */
      errorRate: number;
      attempts: number;
      retryBudgetShare: number | undefined;
      timeoutMs: number | undefined;
      networkMs: number;
      fanout: number;
      breakerOpenShare: number;
    };

export interface DerivedLoad {
  requestClassId: string;
  baseRps: number;
  carries: CarriesFacts;
  isPassThrough: boolean;
  callerWaitP99: CallerWaitFacts;
}

type Term = Derivation["terms"][number];

const deriveCarries = (loads: readonly DerivedLoad[], baseRps: number): Derivation => {
  const [first] = loads;
  if (first === undefined) return { equation: "carries = 0", terms: [], result: 0 };

  const hasCommonFactors = loads.every(
    ({ carries }) =>
      carries.forwardedShare === first.carries.forwardedShare &&
      carries.fanout === first.carries.fanout &&
      carries.trafficShare === first.carries.trafficShare,
  );
  if (!hasCommonFactors) {
    return {
      equation: `carries = ${loads.map((load) => load.requestClassId).join(" + ")}`,
      terms: loads.map((load) => ({
        label: load.requestClassId,
        value: load.baseRps,
        unit: "rps",
      })),
      result: baseRps,
    };
  }

  const { forwardedShare, fanout, trafficShare, breakerOpenShare } = first.carries;
  const terms: Term[] = [
    {
      label: "served",
      value: loads.reduce((sum, load) => sum + load.carries.servedRps, 0),
      unit: "rps",
    },
    ...(forwardedShare === 1
      ? []
      : [{ label: "forwardedShare", value: forwardedShare, unit: "percent" as const }]),
    ...(fanout === 1 ? [] : [{ label: "fanout", value: fanout, unit: "count" as const }]),
    ...(trafficShare === 1
      ? []
      : [{ label: "trafficShare", value: trafficShare, unit: "percent" as const }]),
  ];
  const breakerFactor = breakerOpenShare > 0 ? " × (1 - breakerOpenShare)" : "";

  return {
    equation: `carries = ${terms.map((term) => term.label).join(" × ")}${breakerFactor}`,
    terms: [
      ...terms,
      ...(breakerOpenShare > 0
        ? [{ label: "breakerOpenShare", value: breakerOpenShare, unit: "percent" as const }]
        : []),
    ],
    result: baseRps,
  };
};

const deriveAmplification = (
  attemptedRps: number,
  baseRps: number,
  amplification: number,
): Derivation =>
  baseRps > 0
    ? {
        equation: "amplification = attempted / carries",
        terms: [
          { label: "attempted", value: attemptedRps, unit: "rps" },
          { label: "carries", value: baseRps, unit: "rps" },
        ],
        result: amplification,
      }
    : { equation: "amplification = 1", terms: [], result: amplification };

/**
 * With nothing on the edge that changes a failure, the edge's figure is the target's own rate, and
 * the form says so. A part is a term only where the edge declares what makes it.
 */
const deriveErrorRate = (
  loads: readonly DerivedLoad[],
  errorRate: number,
  breakdown: EdgeErrorBreakdown,
  declares: { breaker: boolean; timeout: boolean },
): Derivation => {
  if (loads.every((load) => load.isPassThrough)) {
    return {
      equation: "fails = targetErrorRate",
      terms: [{ label: "targetErrorRate", value: errorRate, unit: "percent" }],
      result: errorRate,
    };
  }

  const terms: Term[] = [
    ...(declares.breaker
      ? [
          {
            label: "breakerRejectedRate",
            value: breakdown.breakerRejectedRate,
            unit: "percent" as const,
          },
        ]
      : []),
    { label: "targetFailedRate", value: breakdown.targetFailedRate, unit: "percent" },
    ...(declares.timeout
      ? [{ label: "timedOutRate", value: breakdown.timedOutRate, unit: "percent" as const }]
      : []),
  ];

  return {
    equation: `fails = ${terms.map((term) => term.label).join(" + ")}`,
    terms,
    result: errorRate,
  };
};

const toMsTerm = (label: string, value: number): Term => ({ label, value, unit: "ms" });

const deriveCallerWaitP99 = (facts: CallerWaitFacts, waitMs: number): Derivation => {
  if (facts.form === "closed") {
    const { networkMs, targetWaitMs, timeoutMs } = facts;
    const sum = networkMs > 0 ? "network + targetWait" : "targetWait";
    return {
      equation:
        timeoutMs === undefined ? `callerWait = ${sum}` : `callerWait = min(${sum}, timeout)`,
      terms: [
        ...(networkMs > 0 ? [toMsTerm("network", networkMs)] : []),
        toMsTerm("targetWait", targetWaitMs),
        ...(timeoutMs === undefined ? [] : [toMsTerm("timeout", timeoutMs)]),
      ],
      result: waitMs,
    };
  }

  return {
    equation: "callerWait = computed numerically from the terms",
    terms: [
      toMsTerm("targetP50", facts.targetP50Ms),
      toMsTerm("targetP99", facts.targetP99Ms),
      { label: "attemptErrorRate", value: facts.errorRate, unit: "percent" },
      { label: "attempts", value: facts.attempts, unit: "count" },
      ...(facts.retryBudgetShare === undefined
        ? []
        : [{ label: "retryBudgetShare", value: facts.retryBudgetShare, unit: "percent" as const }]),
      ...(facts.timeoutMs === undefined ? [] : [toMsTerm("timeout", facts.timeoutMs)]),
      ...(facts.networkMs > 0 ? [toMsTerm("network", facts.networkMs)] : []),
      ...(facts.fanout > 1
        ? [{ label: "fanout", value: facts.fanout, unit: "count" as const }]
        : []),
      ...(facts.breakerOpenShare > 0
        ? [{ label: "breakerOpenShare", value: facts.breakerOpenShare, unit: "percent" as const }]
        : []),
    ],
    result: waitMs,
  };
};

export const deriveEdgeFigures = ({
  loads,
  baseRps,
  attemptedRps,
  amplification,
  errorRate,
  errorBreakdown,
  declares,
  callerWaitP99,
}: {
  loads: readonly DerivedLoad[];
  baseRps: number;
  attemptedRps: number;
  amplification: number;
  errorRate: number;
  errorBreakdown: EdgeErrorBreakdown;
  declares: { breaker: boolean; timeout: boolean };
  /** The request class that sets the caller's p99 wait, and the wait. Absent on an unawaited edge. */
  callerWaitP99: { load: DerivedLoad; waitMs: number } | undefined;
}): EdgeDerivations => ({
  baseRps: deriveCarries(loads, baseRps),
  amplification: deriveAmplification(attemptedRps, baseRps, amplification),
  errorRate: deriveErrorRate(loads, errorRate, errorBreakdown, declares),
  ...(callerWaitP99 === undefined
    ? {}
    : {
        callerWaitP99: deriveCallerWaitP99(callerWaitP99.load.callerWaitP99, callerWaitP99.waitMs),
      }),
});
