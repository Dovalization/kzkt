import { hasNoAnswers, MIN_SKEW_RATIO } from "@/board/node-figures";
import {
  capitaliseLabel,
  formatCostUnits,
  formatCount,
  formatErrorRate,
  formatLatency,
  formatRps,
  formatUtilisation,
} from "@/shared/lib/format";

import type { Archetype } from "kzkt/registry/component";
import type { NodeState } from "kzkt/simulation/output";
import type { ReactNode } from "react";

export interface HeaderReading {
  label: string;
  /** Pre-formatted, with its unit: "1.2k rps", "109ms", "0.0%". */
  value: string;
  /** A mark beside the label. */
  mark?: ReactNode;
  /** The ⓘ after the label, which opens why the figure is what it is. */
  source?: ReactNode;
  /** Why the model has no figure here, which the reading shows as a muted "—". */
  noValueReason?: string;
}

/** The readings that can have a cause. */
export type SourcedReading = "offered" | "p99" | "errors" | "cost";

interface NodeReadings {
  /** Every reading, in the order the full header lists them. */
  all: HeaderReading[];
  /** The three that stay when the header is compact. */
  compact: HeaderReading[];
}

interface NodeReadingOptions {
  costMark?: ReactNode;
  sources?: Partial<Record<SourcedReading, ReactNode>>;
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
  | "cost"
  | "inQueue"
  | "shed";

/** How much, how long, how it fails, and what it costs. A reading with nothing to say is left out. */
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
  "cost",
];

/** The three readings that stay when the header is compact, by kind. The product owner chose them on 2026-12-19. */
const COMPACT_READINGS: Record<Archetype, readonly ReadingKey[]> = {
  client: ["sends", "p99", "errors"],
  service: ["offered", "p99", "shed"],
  proxy: ["offered", "p99", "shed"],
  datastore: ["offered", "p99", "shed"],
  cache: ["hitRate", "p99", "shed"],
  queue: ["backlog", "inQueue", "offered"],
  stream: ["backlog", "inQueue", "offered"],
};

/** A node offered traffic that it answers none of has no served requests for these to describe. */
const NO_ANSWERS_REASON = {
  p50: "It answers no requests, so there is no p50 to show.",
  p99: "It answers no requests, so there is no p99 to show.",
  inQueue: "It answers no requests, so there is no queue time to show.",
  shed: "It answers no requests, so there is no shed share to show.",
} as const;

export const formatCostReading = (state: NodeState): string =>
  `${formatCostUnits(state.costUnits)} units`;

/** What the fleet dropped of what its rate limit let in. The status row says what the limit refused. */
const getShareShedByTheFleet = (state: NodeState): number => {
  const admittedRps = state.rateLimit?.conformingRps ?? state.offeredRps;
  return admittedRps > 0 ? Math.max(0, admittedRps - state.throughputRps) / admittedRps : 0;
};

const buildReadings = (
  archetype: Archetype,
  state: NodeState,
  { costMark, sources = {} }: NodeReadingOptions,
): Partial<Record<ReadingKey, HeaderReading>> => {
  const offeredText = `${formatRps(state.offeredRps)} rps`;
  const times = {
    p50: { label: "p50", value: formatLatency(state.latencyP50Ms) },
    p99: { label: "p99", value: formatLatency(state.latencyP99Ms), source: sources.p99 },
    errors: {
      label: capitaliseLabel("errors"),
      value: formatErrorRate(state.errorRate),
      source: sources.errors,
    },
  };
  // A source has no capacity, so nothing of it is offered, refused or paid for.
  if (archetype === "client") return { sends: { label: "Sends", value: offeredText }, ...times };

  const { inFlight, skewPenalty = 1 } = state;
  return {
    ...times,
    offered: { label: capitaliseLabel("offered"), value: offeredText, source: sources.offered },
    inQueue: {
      label: capitaliseLabel("in queue"),
      value: formatLatency(state.latencyP99BreakdownMs?.queueingMs ?? 0),
    },
    shed: { label: capitaliseLabel("shed"), value: formatErrorRate(getShareShedByTheFleet(state)) },
    backlog: { label: capitaliseLabel("backlog"), value: formatCount(state.backlog) },
    cost: {
      label: capitaliseLabel("cost"),
      value: formatCostReading(state),
      mark: costMark,
      source: sources.cost,
    },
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
    for (const key of ["p50", "p99", "inQueue", "shed"] as const) {
      const reading = byKey[key];
      if (reading) {
        byKey[key] = { label: reading.label, value: "—", noValueReason: NO_ANSWERS_REASON[key] };
      }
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
  const listed = READING_ORDER.filter((key) => key !== "backlog" || hasBacklog);

  return { all: pick(listed), compact: pick(COMPACT_READINGS[archetype]) };
};
