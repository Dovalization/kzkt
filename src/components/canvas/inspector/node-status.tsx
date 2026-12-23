"use client";

import { getMeterReading, getNominalRps, hasNoAnswers } from "@/board/node-figures";
import { InfoPopover } from "@/components/ui/info-hint";
import { LoadBar } from "@/components/ui/load-bar";
import { STATUS_COLOUR } from "@/shared/lib/colours";
import { ERROR_FLOOR, formatRps, formatUtilisation } from "@/shared/lib/format";

import { useFindings, useFindingsWithheld } from "../findings-provider";
import { IssueRow, SEVERITY_ICON, useShowFinding } from "../issues-panel";
import { CellIcon } from "./health-card";
import { PanelHeading } from "./health-panel";
import { CeilingFormula } from "./reading-sources";
import { StatusSection } from "./status-section";
import { getQuietWayOut, getStatusWayOut } from "./status-way-out";

import type { HealthCellWords } from "./health-card";
import type { HeaderReading } from "./node-readings";
import type { NameAs, StatusFigure, StatusSize } from "./status-section";
import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, NodeState } from "kzkt/simulation/output";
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
}

interface IssuesProps {
  findings: readonly Finding[];
}

interface StatusWordProps {
  now: HealthCellWords;
  /** What follows the meaning of the status, as the formula of what a pool can serve. */
  buildAfter?: (close: () => void) => ReactNode;
}

interface StatusPanelProps {
  now: HealthCellWords;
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
  side: "left",
  sideOffset: 12,
  anchorSelector: "[data-slot=sidebar-container]",
  popoverClassName: "w-96 max-w-[90vw] p-3 text-sm text-popover-foreground",
} as const;

/** Errors take the colour of a failure from the floor that the board reads them at. */
const toFigure = (reading: HeaderReading, state: NodeState): StatusFigure => ({
  label: reading.label,
  value: reading.value,
  noValueReason: reading.noValueReason,
  source: reading.source,
  ...(reading.label === "Errors" &&
    state.errorRate >= ERROR_FLOOR && { tone: STATUS_COLOUR.saturated }),
});

const isOnThisNode = (nodeId: string) => (finding: Finding) =>
  finding.subjects.some((subject) => subject.kind === "node" && subject.id === nodeId);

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
}: NodeStatusSectionProps) {
  const findings = useFindings().filter(isOnThisNode(node.id));
  const isWithheld = useFindingsWithheld();

  const shedTick = shedAbove < 1 ? shedAbove : undefined;
  const utilisationText = hasNoAnswers(state)
    ? "—"
    : formatUtilisation(state.utilisation, shedTick);
  const offeredText = `${formatRps(state.offeredRps)} rps`;
  const isSource = component.archetype === "client";
  const hasBar = hasCeiling && !isSource;
  const nominalRps = getNominalRps(node, component, state.replicas);
  const meterReading = getMeterReading(state, nominalRps);
  // A client sends, and a third-party API is offered: neither has a capacity to fill.
  const corner = hasBar
    ? { figure: utilisationText, name: buildUtilisationName("Utilisation") }
    : { figure: offeredText, name: isSource ? "Sends" : "Offered" };
  const figures = readings
    .filter((each) => FIGURE_LABELS.includes(each.label))
    .map((each) => toFigure(each, state));

  const statusWayOut = getStatusWayOut({
    status: state.status,
    rateLimitRps: node.rateLimitRps,
    shedAbove,
  });
  const issues =
    findings.length > 0 ? <Issues findings={findings} /> : getQuietWayOut(state.status);
  // In a scenario the issues are the exercise, so the section claims none.
  const wayOut = now.cause ?? statusWayOut ?? (isWithheld ? null : issues);

  return (
    <StatusSection
      size={size}
      nameAs={nameAs}
      icon={<CellIcon cell={now} className="shrink-0" />}
      word={
        <StatusWord
          now={now}
          buildAfter={(close) => (
            <CeilingFormula node={node} component={component} state={state} onSelectEdge={close} />
          )}
        />
      }
      wayOut={wayOut}
      corner={corner}
      bar={
        hasBar && (
          <LoadBar
            reading={meterReading}
            utilisation={state.utilisation}
            status={state.status}
            shedAbove={shedTick}
          />
        )
      }
      figures={figures}
    />
  );
}

/** The status word opens what the status means for this node. Its issues have their own panel. */
function StatusWord({ now, buildAfter }: StatusWordProps) {
  return (
    <InfoPopover
      {...PANEL_PLACE}
      label={now.label}
      buttonLabel={now.name}
      popoverLabel="Status"
      className="truncate"
    >
      {(close) => {
        const after = buildAfter?.(close);
        return <StatusPanel now={now} after={after} />;
      }}
    </InfoPopover>
  );
}

function StatusPanel({ now, after }: StatusPanelProps) {
  return (
    <div data-slot="health-panel" className="flex flex-col gap-2">
      <PanelHeading>
        <CellIcon cell={now} className="size-4" />
        <span className="min-w-0">{now.label}</span>
      </PanelHeading>
      {now.detail && <div className="flex flex-col">{now.detail}</div>}
      {after}
    </div>
  );
}

/** "2 issues", with the shape of the worst of them, which opens them and their fixes. */
function Issues({ findings }: IssuesProps) {
  const show = useShowFinding();
  const worst = findings[0];
  if (!worst) return null;
  const Icon = SEVERITY_ICON[worst.severity];
  const count = findings.length === 1 ? "1 issue" : `${String(findings.length)} issues`;

  return (
    <>
      <Icon aria-hidden className="size-3.5 shrink-0 self-center text-muted-foreground" />
      <InfoPopover {...PANEL_PLACE} label={count} buttonLabel={count} popoverLabel="Issues">
        <div className="-mx-3 flex flex-col">
          {findings.map((finding) => (
            <IssueRow
              key={finding.ruleId}
              finding={finding}
              onShow={() => {
                show(finding);
              }}
            />
          ))}
        </div>
      </InfoPopover>
    </>
  );
}
