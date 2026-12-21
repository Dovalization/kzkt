import { hasNoAnswers } from "@/board/node-figures";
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
  /** A control after the value, as the ⓘ that opens the formula behind it. */
  info?: ReactNode;
  /** A line under the reading that qualifies it. */
  note?: string;
  /** Why the model has no figure here, which the reading shows as a muted "—". */
  noValueReason?: string;
}

interface NodeReadings {
  /** Every reading, in the order the full header lists them. */
  all: HeaderReading[];
  /** The three that stay when the header is compact. */
  compact: HeaderReading[];
}

interface NodeReadingOptions {
  shedByTheFleet: number;
  costMark?: ReactNode;
  /** Under Shed: what the reading leaves out. */
  shedNote?: string;
  /** The rate a full pool lets through, where the pool binds. */
  servesUp?: { value: string; info: ReactNode };
}

type ReadingKey =
  "offered" | "hitRate" | "p99" | "inQueue" | "shed" | "backlog" | "servesUp" | "cost";

/** The three readings that stay when the header is compact, by kind. The product owner chose them on 2026-12-19. */
const COMPACT_READINGS: Record<Exclude<Archetype, "client">, readonly ReadingKey[]> = {
  service: ["offered", "p99", "shed"],
  proxy: ["offered", "p99", "shed"],
  datastore: ["offered", "p99", "shed"],
  cache: ["hitRate", "p99", "shed"],
  queue: ["backlog", "inQueue", "offered"],
  stream: ["backlog", "inQueue", "offered"],
};

/** Cost is last because it is about what is provisioned, not what is happening. */
const READING_ORDER: readonly ReadingKey[] = [
  "offered",
  "hitRate",
  "p99",
  "inQueue",
  "shed",
  "backlog",
  "servesUp",
  "cost",
];

/** A node offered traffic that it answers none of has no served requests for these to describe. */
const NO_ANSWERS_REASON = {
  p99: "It answers no requests, so there is no p99 to show.",
  inQueue: "It answers no requests, so there is no queue time to show.",
  shed: "It answers no requests, so there is no shed share to show.",
} as const;

const withNoValue = (reading: HeaderReading, reason: string): HeaderReading => ({
  ...reading,
  value: "—",
  noValueReason: reason,
});

export const SOURCE_FOOTNOTE = "The traffic control in the toolbar sets the rate it sends.";

/** A source has no capacity, so no usage, queue or shed: what it sends and what comes back. */
const buildSourceReadings = (state: NodeState): NodeReadings => {
  const sends = { label: "Sends", value: `${formatRps(state.offeredRps)} rps` };
  const p99 = { label: capitaliseLabel("p99"), value: formatLatency(state.latencyP99Ms) };
  const errors = { label: capitaliseLabel("errors"), value: formatErrorRate(state.errorRate) };
  // A source has no concurrency limit, so its backlog is all it holds in flight.
  const inFlight = { label: capitaliseLabel("in flight"), value: formatCount(state.backlog) };

  return { all: [sends, p99, errors, inFlight], compact: [sends, p99, errors] };
};

export const buildNodeReadings = (
  archetype: Archetype,
  state: NodeState,
  { shedByTheFleet, costMark, shedNote, servesUp }: NodeReadingOptions,
): NodeReadings => {
  if (archetype === "client") return buildSourceReadings(state);

  const byKey: Partial<Record<ReadingKey, HeaderReading>> = {
    offered: { label: capitaliseLabel("offered"), value: `${formatRps(state.offeredRps)} rps` },
    p99: { label: "p99", value: formatLatency(state.latencyP99Ms) },
    inQueue: {
      label: capitaliseLabel("in queue"),
      value: formatLatency(state.latencyP99BreakdownMs?.queueingMs ?? 0),
    },
    shed: {
      label: capitaliseLabel("shed"),
      value: formatErrorRate(shedByTheFleet),
      ...(shedNote !== undefined && { note: shedNote }),
    },
    backlog: { label: capitaliseLabel("backlog"), value: formatCount(state.backlog) },
    ...(servesUp !== undefined && {
      servesUp: { label: "Serves up to", value: servesUp.value, info: servesUp.info },
    }),
    cost: {
      label: capitaliseLabel("cost"),
      value: `${formatCostUnits(state.costUnits)} units`,
      ...(costMark !== undefined && { mark: costMark }),
    },
    ...(archetype === "cache" &&
      state.hitRate !== undefined && {
        hitRate: { label: capitaliseLabel("hit rate"), value: formatUtilisation(state.hitRate) },
      }),
  };
  if (hasNoAnswers(state)) {
    for (const key of ["p99", "inQueue", "shed"] as const) {
      const reading = byKey[key];
      if (reading) byKey[key] = withNoValue(reading, NO_ANSWERS_REASON[key]);
    }
  }
  const pick = (keys: readonly ReadingKey[]) =>
    keys.flatMap((key) => {
      const reading = byKey[key];
      return reading ? [reading] : [];
    });

  return { all: pick(READING_ORDER), compact: pick(COMPACT_READINGS[archetype]) };
};
