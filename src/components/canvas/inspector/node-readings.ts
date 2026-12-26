import { formatErrorRateOf, formatLatencyOf, formatRpsOf } from "kzkt/simulation/figure-format";
import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";

import { hasNoAnswers, isLatencyOfConnections, MIN_SKEW_RATIO } from "@/board/node-figures";
import { STATUS_COLOUR } from "@/shared/lib/colours";
import { capitaliseLabel, formatCount, formatUtilisation } from "@/shared/lib/format";

import type { Tone } from "@/shared/lib/colours";
import type { Archetype } from "kzkt/registry/component";
import type { NodeState } from "kzkt/simulation/output";
import type { ReactNode } from "react";

export interface HeaderReading {
  label: string;
  /** Pre-formatted, with its unit: "1.2k rps", "109ms", "0.0%". */
  value: string;
  /** A mark beside the label. */
  mark?: ReactNode;
  /** The label as a dotted name, which opens why the figure is what it is. */
  source?: ReactNode;
  /** Why the model has no figure here, which the reading shows as a muted "—". */
  noValueReason?: string;
  /** The value is words, as "no response", and is set as words rather than as a figure. */
  isWords?: boolean;
  /** Errors take the colour of a failure from the floor that the board reads them at. */
  tone?: Tone | undefined;
}

/** The readings that can have a cause. */
export type SourcedReading = "p99" | "errors";

interface NodeReadings {
  /** Every reading, in the order the full header lists them. */
  all: HeaderReading[];
  /** The two that stay when the header is compact. */
  compact: HeaderReading[];
}

interface NodeReadingOptions {
  sources?: Partial<Record<SourcedReading, ReactNode>>;
  /** Why the answers of this node have no end value, as on a loop whose load never settles. */
  noEndValueReason?: string | undefined;
}

type ReadingKey =
  | "sends"
  | "hitRate"
  | "offered"
  | "inFlight"
  | "skew"
  | "backlog"
  | "p50"
  | "p99"
  | "errors"
  | "inQueue";

/** How much, how long and how it fails. A reading with nothing to say is left out. */
const READING_ORDER: readonly ReadingKey[] = [
  "sends",
  "hitRate",
  "offered",
  "inFlight",
  "skew",
  "backlog",
  "p50",
  "p99",
  "errors",
];

/** The two readings that stay when the header is compact, by kind. A queue's wait is its time in queue. */
const COMPACT_READINGS: Record<Archetype, readonly ReadingKey[]> = {
  client: ["p99", "errors"],
  service: ["p99", "errors"],
  proxy: ["p99", "errors"],
  datastore: ["p99", "errors"],
  cache: ["p99", "errors"],
  queue: ["inQueue", "errors"],
  stream: ["inQueue", "errors"],
};

/** A node offered traffic that it answers none of has no served requests for these to describe. */
const NO_ANSWERS_REASON = {
  p50: "No request gets a response, so there is no p50 to show.",
  p99: "No request gets a response, so there is no p99 to show.",
  inQueue: "No request gets a response, so there is no queue time to show.",
} as const;

const buildReadings = (
  archetype: Archetype,
  state: NodeState,
  { sources = {} }: NodeReadingOptions,
): Partial<Record<ReadingKey, HeaderReading>> => {
  const offeredText = `${formatRpsOf(state, state.offeredRps)} rps`;
  const times = {
    p50: { label: "p50", value: formatLatencyOf(state, state.latencyP50Ms) },
    p99: { label: "p99", value: formatLatencyOf(state, state.latencyP99Ms), source: sources.p99 },
    errors: {
      label: capitaliseLabel("errors"),
      value: formatErrorRateOf(state, state.errorRate),
      source: sources.errors,
      ...(state.errorRate >= FAILING_ERROR_SHARE && { tone: STATUS_COLOUR.saturated }),
    },
  };
  // A source has no capacity, so nothing of it is offered or refused.
  if (archetype === "client") return { sends: { label: "Sends", value: offeredText }, ...times };

  const { inFlight, skewPenalty = 1 } = state;
  return {
    ...times,
    offered: { label: capitaliseLabel("offered"), value: offeredText },
    inQueue: {
      label: capitaliseLabel("in queue"),
      value: formatLatencyOf(state, state.latencyP99BreakdownMs?.queueingMs ?? 0),
    },
    backlog: { label: capitaliseLabel("backlog"), value: formatCount(state.backlog) },
    ...(inFlight && {
      inFlight: {
        label: capitaliseLabel("in flight"),
        value: `${formatCount(inFlight.count)}/${formatCount(inFlight.limit)}`,
      },
    }),
    ...(skewPenalty >= MIN_SKEW_RATIO && {
      skew: { label: capitaliseLabel("skew"), value: `×${skewPenalty.toFixed(1)}` },
    }),
    ...(archetype === "cache" &&
      state.hitRate !== undefined && {
        hitRate: { label: capitaliseLabel("hit rate"), value: formatUtilisation(state.hitRate) },
      }),
  };
};

export const buildNodeReadings = (
  archetype: Archetype,
  state: NodeState,
  options: NodeReadingOptions = {},
): NodeReadings => {
  const byKey = buildReadings(archetype, state, options);
  if (hasNoAnswers(state)) {
    for (const key of ["p50", "p99", "inQueue"] as const) {
      const reading = byKey[key];
      if (reading) {
        byKey[key] = { label: reading.label, value: "—", noValueReason: NO_ANSWERS_REASON[key] };
      }
    }
  }
  const { noEndValueReason } = options;
  if (noEndValueReason !== undefined) {
    for (const key of ["p50", "p99", "inQueue", "errors"] as const) {
      const reading = byKey[key];
      if (reading)
        byKey[key] = { label: reading.label, value: "—", noValueReason: noEndValueReason };
    }
  }
  const pick = (keys: readonly ReadingKey[]) =>
    keys.flatMap((key) => {
      const reading = byKey[key];
      return reading ? [reading] : [];
    });

  // On a service the backlog is work that waits on its threads, which the p99 already counts.
  const isQueue = archetype === "queue" || archetype === "stream";
  const hasBacklog = isQueue && state.backlog >= 1;
  const isConnections = isLatencyOfConnections(state, archetype);
  const isListed = (key: ReadingKey): boolean => {
    if (key === "backlog") return hasBacklog;
    return !isConnections || (key !== "p50" && key !== "p99");
  };
  // The connections held take the place of the p99, as on the board.
  const compactKeys = COMPACT_READINGS[archetype].map((key) =>
    isConnections && key === "p99" ? "inFlight" : key,
  );

  return { all: pick(READING_ORDER.filter(isListed)), compact: pick(compactKeys) };
};
