"use client";

import { toRequestClassKinds } from "kzkt/simulation/workload";

import { hasNoAnswers } from "@/board/node-figures";
import { LoadBar } from "@/components/ui/load-bar";
import { ERROR_FLOOR } from "@/shared/lib/format";

import { useFindings, useFindingsWithheld } from "../findings-provider";
import { useSolution, useSolveInput } from "../solution-provider";
import { CellIcon } from "./health-card";
import { Issues, StatusWord } from "./node-status";
import { StatusSection } from "./status-section";

import type { EdgeReadings } from "./edge-readings";
import type { StatusFigure } from "./status-section";
import type { Edge } from "kzkt/design/design";
import type { EdgeState, Finding, NodeState } from "kzkt/simulation/output";
import type { RequestClassKind } from "kzkt/simulation/workload";

interface EdgeStatusSectionProps {
  edge: Edge;
  state: EdgeState;
  readings: EdgeReadings;
}

interface CarriedRates {
  readRps: number;
  writeRps: number;
}

const FIGURE_LABELS: readonly string[] = ["Wait p50", "Wait p99", "Errors"];

const isOnThisEdge = (edgeId: string) => (finding: Finding) =>
  finding.subjects.some((subject) => subject.kind === "edge" && subject.id === edgeId);

/** What the edge carries of each kind. With one request class there is no split to read. */
const splitCarried = (
  state: EdgeState,
  kinds: ReadonlyMap<string, RequestClassKind>,
): CarriedRates => {
  const byRequestClass = state.byRequestClass;
  if (!byRequestClass) {
    const [onlyKind] = kinds.values();
    return onlyKind === "write"
      ? { readRps: 0, writeRps: state.baseRps }
      : { readRps: state.baseRps, writeRps: 0 };
  }

  return Object.entries(byRequestClass).reduce<CarriedRates>(
    (rates, [requestClassId, classState]) =>
      kinds.get(requestClassId) === "write"
        ? { ...rates, writeRps: rates.writeRps + classState.baseRps }
        : { ...rates, readRps: rates.readRps + classState.baseRps },
    { readRps: 0, writeRps: 0 },
  );
};

/**
 * The wait of a call that nobody waits on, or that gets no answer, is not a figure to read: the
 * solver still gives one, and a number there would say that somebody waits that long.
 */
const getWaitWords = (edge: Edge, target: NodeState | undefined): string | undefined => {
  if (edge.mode === "async" && edge.awaited !== true) return "none";
  return target !== undefined && hasNoAnswers(target) ? "no response" : undefined;
};

/**
 * The status of an edge at the top of its inspector, as a node's is: the word and why, what it
 * carries in the corner, its reads and writes as the bar, and what its caller waits.
 */
export function EdgeStatusSection({ edge, state, readings }: EdgeStatusSectionProps) {
  const { workload } = useSolveInput();
  const target = useSolution().nodes[edge.to.nodeId];
  const findings = useFindings().filter(isOnThisEdge(edge.id));
  const isWithheld = useFindingsWithheld();

  const now = readings.statusCell;
  const kinds = toRequestClassKinds(workload);
  const carried = splitCarried(state, kinds);
  const isCarrying = carried.readRps + carried.writeRps > 0;
  const bar = isCarrying && <LoadBar readRps={carried.readRps} writeRps={carried.writeRps} />;
  const carries = readings.all.find((reading) => reading.label === "Carries");
  const corner = carries && { figure: carries.value, name: carries.source ?? carries.label };

  const waitWords = getWaitWords(edge, target);
  const shownReadings = readings.all.filter(
    (reading) =>
      FIGURE_LABELS.includes(reading.label) &&
      (waitWords === undefined || !reading.label.startsWith("Wait")),
  );
  const readingFigures: StatusFigure[] = shownReadings.map((reading) => ({
    label: reading.label,
    value: reading.value,
    noValueReason: reading.noValueReason,
    source: reading.source,
    ...(reading.label === "Errors" &&
      state.errorRate >= ERROR_FLOOR && { tone: "status-saturated" as const }),
  }));
  const waitFigure: StatusFigure[] =
    waitWords === undefined ? [] : [{ label: "Wait", value: waitWords, isWords: true }];
  const figures = [...waitFigure, ...readingFigures];

  const issues = findings.length > 0 ? <Issues findings={findings} /> : "no issues";
  // In a scenario the issues are the exercise, so the section claims none.
  const wayOut = now.cause ?? (isWithheld ? null : issues);

  return (
    <StatusSection
      icon={<CellIcon cell={now} className="shrink-0" />}
      word={<StatusWord now={now} bar={bar} />}
      wayOut={wayOut}
      corner={corner}
      bar={bar}
      figures={figures}
    />
  );
}
