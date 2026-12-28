"use client";

import { formatRps, formatRpsOf } from "kzkt/simulation/figure-format";

import {
  getMeterReading,
  getNominalRps,
  hasNoAnswers,
  isLatencyOfConnections,
} from "@/board/node-figures";
import { InfoPopover } from "@/components/ui/info-hint";
import { LoadBar } from "@/components/ui/load-bar";
import {
  PanelCard,
  PanelCardBody,
  PanelCardFigure,
  PanelCardHeader,
  PanelCardTitle,
} from "@/components/ui/panel";
import { formatCount, formatUtilisation, plural } from "@/shared/lib/format";

import { IssueRow, SEVERITY_ICON, useShowIssue } from "../issues-panel";
import { useIssues, useIssuesWithheld } from "../issues-provider";
import { useSolvedDesign } from "../solution-provider";
import { placeBesideTheInspector } from "./beside-the-inspector";
import { SilentCallers } from "./cause-line";
import { CellIcon } from "./health-card";
import { DOWN_LINE } from "./health-card-words";
import { NoValue } from "./reading";
import { CeilingFormula } from "./reading-sources";
import { StatusLine, StatusSection } from "./status-section";
import { getQuietWayOut, getStatusWayOut } from "./status-way-out";
import { useNoEndValue } from "./use-no-end-value";

import type { HealthCellWords } from "./health-card";
import type { HeaderReading } from "./node-readings";
import type { NameAs, StatusFigure, StatusForm, StatusSize } from "./status-section";
import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { IssueSubject } from "kzkt/simulation/output";
import type { Issue, NodeState } from "kzkt/simulation/output";
import type { ReactNode } from "react";

interface NodeStatusSectionProps {
  node: NodeInstance;
  component: ComponentDefinition;
  state: NodeState;
  /** The words of the status, its cause and its panel. */
  now: HealthCellWords;
  readings: readonly HeaderReading[];
  /** Where the component starts to shed, as a share. 1 where it does not. */
  shedAbove: number;
  /** A component that states neither a rate nor a pool has no capacity for a bar to fill. */
  hasCeiling: boolean;
  /** The formula of the utilisation, opened by its name in the corner. */
  buildUtilisationName: (label: string) => ReactNode;
  size?: StatusSize | undefined;
  nameAs?: NameAs | undefined;
  /** The whole section, or the one line of a compact header. */
  form?: StatusForm | undefined;
}

interface IssuesProps {
  issues: readonly Issue[];
  /** The node or call of the inspector, where its cards switch a rule off. */
  at: IssueSubject;
}

type IssuesLineProps = IssuesProps;

interface StatusWordProps {
  now: HealthCellWords;
  /** The figure at the top of the inspector, in the title bar of the panel. */
  figure?: ReactNode;
  /** The node's load bar, under the title of the panel. */
  bar: ReactNode;
  /** What follows the meaning of the status, as the formula of what a pool can serve. */
  after?: ReactNode;
}

interface StatusPanelProps {
  now: HealthCellWords;
  figure?: ReactNode;
  bar: ReactNode;
  after?: ReactNode;
}

/** The figures under the bar. What the bar already states, and how long a wait is, are not here. */
const FIGURE_LABELS: readonly string[] = [
  "Hit rate",
  "In flight",
  "Backlog",
  "Skew",
  "p50",
  "p99",
  "Errors",
];

const PANEL_PLACE = {
  place: placeBesideTheInspector,
  popoverClassName: "w-96 max-w-[90vw] p-3 text-sm text-popover-foreground",
} as const;

/** The status panel is a card of its own, so the popover around it draws no surface. */
const STATUS_PANEL_PLACE = {
  ...PANEL_PLACE,
  popoverClassName: "w-auto max-w-[90vw] gap-0 bg-transparent p-0 shadow-none ring-0",
} as const;

const toFigure = (reading: HeaderReading): StatusFigure => ({
  label: reading.label,
  value: reading.value,
  noValueReason: reading.noValueReason,
  source: reading.source,
  tone: reading.tone,
});

const isOnThisNode = (nodeId: string) => (issue: Issue) =>
  issue.subjects.some((subject) => subject.kind === "node" && subject.id === nodeId);

/**
 * The status of a node at the top of its inspector: the word and why, its utilisation in the
 * corner, the board's meter as a bar, and the figures that the bar does not state.
 */
export function NodeStatusSection({
  node,
  component,
  state,
  now,
  readings,
  shedAbove,
  hasCeiling,
  buildUtilisationName,
  size,
  nameAs,
  form = "section",
}: NodeStatusSectionProps) {
  const issues = useIssues().filter(isOnThisNode(node.id));
  const nodePlace = { kind: "node", id: node.id } as const;
  const design = useSolvedDesign();
  const isWithheld = useIssuesWithheld();

  const noEndValue = useNoEndValue(node.id);
  const shedTick = shedAbove < 1 ? shedAbove : undefined;
  const noUtilisationReason = hasNoAnswers(state) ? DOWN_LINE : noEndValue?.reason;
  const utilisationFigure =
    noUtilisationReason === undefined ? (
      formatUtilisation(state.utilisation, shedTick)
    ) : (
      <NoValue reason={noUtilisationReason} />
    );
  const offeredText = `${formatRpsOf(state, state.offeredRps)} rps`;
  const isSource = component.archetype === "client";
  const hasBar = hasCeiling && !isSource;
  const nominalRps = getNominalRps(node, component, state.replicas);
  const inFlight = isLatencyOfConnections(state, component.archetype) ? state.inFlight : undefined;
  const meterReading = inFlight
    ? `${formatCount(inFlight.count)} / ${formatCount(inFlight.limit)} connections`
    : getMeterReading(state, nominalRps);
  const isIdle = state.status === "idle";
  const isDown = state.status === "down";
  const isCompact = isIdle || isDown;
  const callerIds = [
    ...new Set(
      design.edges.filter((edge) => edge.to.nodeId === node.id).map((edge) => edge.from.nodeId),
    ),
  ];
  // A client sends, and a third-party API is offered: neither has a capacity to fill.
  const measuredCorner = hasBar
    ? { figure: utilisationFigure, name: buildUtilisationName("Utilisation") }
    : { figure: offeredText, name: isSource ? "Sends" : "Offered" };
  // With nothing to measure, the corner says what the node could do, or what it fails.
  const idleCorner = hasBar
    ? { figure: `${formatRps(nominalRps)} rps`, name: "Capacity" }
    : undefined;
  const downCorner = state.offeredRps > 0 ? { figure: "100%", name: "Errors" } : undefined;
  const corner = isIdle ? idleCorner : isDown ? downCorner : measuredCorner;
  const isFigure = (label: string): boolean =>
    inFlight ? label !== "In flight" : FIGURE_LABELS.includes(label);
  const figures = readings.filter((each) => isFigure(each.label)).map(toFigure);

  const statusWayOut = getStatusWayOut({
    status: state.status,
    rateLimitRps: node.rateLimitRps,
    shedAbove,
  });
  const issueList =
    issues.length > 0 ? <Issues issues={issues} at={nodePlace} /> : getQuietWayOut(state.status);
  const idleReason = isSource ? (
    "no traffic in the workload"
  ) : (
    <SilentCallers callerIds={callerIds} />
  );
  // In a scenario the issues are the exercise, so the section claims none.
  const wayOut = isIdle
    ? idleReason
    : (now.cause ?? statusWayOut ?? (isWithheld ? null : issueList));
  // Where the second line names a cause or a limit, the panel gives the issues after the cause.
  const hasIssuesBelow = wayOut !== issueList && !isWithheld && issues.length > 0;
  const bar = hasBar && (
    <LoadBar
      reading={meterReading}
      utilisation={state.utilisation}
      status={state.status}
      shedAbove={shedTick}
    />
  );
  // A node that is down answers nothing, so its panel has no utilisation to draw.
  const panelBar = state.status !== "down" && bar;
  const icon = <CellIcon cell={now} className="shrink-0" />;
  const word = (
    <StatusWord
      now={now}
      figure={corner?.figure}
      bar={panelBar}
      after={
        <>
          {hasIssuesBelow && <IssuesLine issues={issues} at={nodePlace} />}
          <CeilingFormula node={node} component={component} state={state} />
        </>
      }
    />
  );
  if (form === "line") return <StatusLine icon={icon} word={word} bar={!isCompact && bar} />;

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
      isCompact={isCompact}
    />
  );
}

/** The status word opens what the status means for this node. Its issues have their own panel. */
export function StatusWord({ now, figure, bar, after }: StatusWordProps) {
  return (
    <InfoPopover
      {...STATUS_PANEL_PLACE}
      label={now.label}
      buttonLabel={now.name}
      popoverLabel="Status"
      className="truncate"
    >
      <StatusPanel now={now} figure={figure} bar={bar} after={after} />
    </InfoPopover>
  );
}

/** The status as a card: its word in a bar of its tone, the node's load bar, and what it means. */
function StatusPanel({ now, figure, bar, after }: StatusPanelProps) {
  const icon = <CellIcon cell={now} className="shrink-0" />;
  return (
    <PanelCard data-slot="health-panel">
      <PanelCardHeader tone={now.tone} icon={icon}>
        <PanelCardTitle>{now.label}</PanelCardTitle>
        {figure && <PanelCardFigure>{figure}</PanelCardFigure>}
      </PanelCardHeader>
      {bar}
      {now.detail && <PanelCardBody>{now.detail}</PanelCardBody>}
      {after}
    </PanelCard>
  );
}

/**
 * Where an issue is about more than one thing, its fix reaches all of them: "on 3 nodes", "on 1 node
 * and 2 calls". An issue about this one thing alone has nothing to say.
 */
const describeReach = (issue: Issue): string | undefined => {
  if (issue.subjects.length < 2) return undefined;
  const nodeCount = issue.subjects.filter((subject) => subject.kind === "node").length;
  const callCount = issue.subjects.length - nodeCount;
  const nodes = plural(nodeCount, "node", "nodes");
  const calls = plural(callCount, "call", "calls");
  if (callCount === 0) return `on ${nodes}`;
  return nodeCount === 0 ? `on ${calls}` : `on ${nodes} and ${calls}`;
};

/** The issues as the last line of a status's panel, below a cause that took the way out. */
export function IssuesLine({ issues, at }: IssuesLineProps) {
  return (
    <PanelCardBody
      data-slot="status-issues"
      className="flex-row items-center gap-1 border-t border-border"
    >
      <Issues issues={issues} at={at} />
    </PanelCardBody>
  );
}

/** "2 issues", with the shape of the worst of them, which opens them and their fixes. */
export function Issues({ issues, at }: IssuesProps) {
  const show = useShowIssue();
  const worst = issues[0];
  if (!worst) return null;
  const Icon = SEVERITY_ICON[worst.severity];
  const count = issues.length === 1 ? "1 issue" : `${String(issues.length)} issues`;

  return (
    <>
      <Icon aria-hidden className="size-3.5 shrink-0 self-center text-muted-foreground" />
      <InfoPopover {...PANEL_PLACE} label={count} buttonLabel={count} popoverLabel="Issues">
        <div className="-mx-3 flex flex-col">
          {issues.map((issue) => {
            const reach = describeReach(issue);
            return (
              <IssueRow
                key={issue.ruleId}
                issue={issue}
                reach={reach}
                at={at}
                onShow={() => {
                  show(issue);
                }}
              />
            );
          })}
        </div>
      </InfoPopover>
    </>
  );
}
