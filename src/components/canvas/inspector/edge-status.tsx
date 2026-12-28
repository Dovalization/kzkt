"use client";

import { toRequestClassKinds } from "kzkt/simulation/workload";

import { LoadBar } from "@/components/ui/load-bar";

import { useIssues, useIssuesWithheld } from "../issues-provider";
import { useSolveInput } from "../solution-provider";
import { SilentCallers } from "./cause-line";
import { CellIcon } from "./health-card";
import { Issues, IssuesLine, StatusWord } from "./node-status";
import { StatusLine, StatusSection } from "./status-section";

import type { EdgeReadings } from "./edge-readings";
import type { NameAs, StatusFigure, StatusForm, StatusSize } from "./status-section";
import type { Edge } from "kzkt/design/design";
import type { EdgeState, Issue } from "kzkt/simulation/output";
import type { RequestClassKind } from "kzkt/simulation/workload";

interface EdgeStatusSectionProps {
  edge: Edge;
  state: EdgeState;
  readings: EdgeReadings;
  /** The whole section, or the one line of a compact header. */
  form?: StatusForm | undefined;
  size?: StatusSize | undefined;
  nameAs?: NameAs | undefined;
}

interface CarriedRates {
  readRps: number;
  writeRps: number;
}

const FIGURE_LABELS: readonly string[] = ["Wait", "Wait p50", "Wait p99", "Errors"];

const isOnThisEdge = (edgeId: string) => (issue: Issue) =>
  issue.subjects.some((subject) => subject.kind === "edge" && subject.id === edgeId);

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
 * The status of an edge at the top of its inspector, as a node's is: the word and why, what it
 * carries in the corner, its reads and writes as the bar, and what its caller waits.
 */
export function EdgeStatusSection({
  edge,
  state,
  readings,
  form = "section",
  size,
  nameAs,
}: EdgeStatusSectionProps) {
  const { workload } = useSolveInput();
  const issues = useIssues().filter(isOnThisEdge(edge.id));
  const edgePlace = { kind: "edge", id: edge.id } as const;
  const isWithheld = useIssuesWithheld();

  const now = readings.statusCell;
  const kinds = toRequestClassKinds(workload);
  const carried = splitCarried(state, kinds);
  const isCarrying = carried.readRps + carried.writeRps > 0;
  const bar = isCarrying && <LoadBar readRps={carried.readRps} writeRps={carried.writeRps} />;
  const carries = readings.all.find((reading) => reading.label === "Carries");
  // An edge that carries nothing and has no cause has nothing to measure, and its caller is the
  // reason. A breaker that is always open carries nothing too, and it is the cause.
  const isSilent = !isCarrying && now.cause == null;
  const corner = isSilent
    ? undefined
    : carries && { figure: carries.value, name: carries.source ?? carries.label };

  const shownReadings = readings.all.filter((reading) => FIGURE_LABELS.includes(reading.label));
  const figures: StatusFigure[] = shownReadings.map((reading) => ({
    label: reading.label,
    value: reading.value,
    noValueReason: reading.noValueReason,
    source: reading.source,
    isWords: reading.isWords,
    tone: reading.tone,
  }));

  const issueList = issues.length > 0 ? <Issues issues={issues} at={edgePlace} /> : "no issues";
  // In a scenario the issues are the exercise, so the section claims none.
  // Where the second line names a cause or the silent caller, the panel gives the issues after it.
  const hasIssuesBelow = !isWithheld && issues.length > 0 && (isSilent || now.cause != null);
  const wayOut = isSilent ? (
    <SilentCallers callerIds={[edge.from.nodeId]} />
  ) : (
    (now.cause ?? (isWithheld ? null : issueList))
  );

  const icon = <CellIcon cell={now} className="shrink-0" />;
  const word = (
    <StatusWord
      now={now}
      bar={bar}
      after={hasIssuesBelow && <IssuesLine issues={issues} at={edgePlace} />}
    />
  );
  if (form === "line") return <StatusLine icon={icon} word={word} bar={bar} />;

  return (
    <StatusSection
      size={size}
      nameAs={nameAs}
      icon={icon}
      word={word}
      wayOut={wayOut}
      corner={corner}
      bar={bar}
      figures={figures}
      isCompact={isSilent}
    />
  );
}
