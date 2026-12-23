"use client";

import { Fragment, useId } from "react";

import { findErrorSources, findWaitSources } from "kzkt/simulation/figure-sources";
import { getRefusedShare } from "kzkt/simulation/refused-share";
import { isByRequestClassWrapped } from "kzkt/simulation/solver/by-request-class";
import { DEFAULT_AUTOSCALE_TARGET } from "kzkt/simulation/solver/node";

import { findNodeCause } from "@/board/node-cause";
import { hasNoAnswers, isFailingBehindItsStatus } from "@/board/node-figures";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  formatCostUnits,
  formatCount,
  formatErrorRate,
  formatUtilisation,
} from "@/shared/lib/format";

import { useDesignStore } from "../design-provider";
import { useSolution, useSolveInput } from "../solution-provider";
import { useTextBuffer } from "../use-text-buffer";
import { ClientTrafficSection } from "./client-traffic-section";
import { ComponentGuess } from "./component-guess";
import { ComponentLine } from "./component-line";
import { ConfidenceMark, toSoftTier, toTermSoftTier } from "./confidence-mark";
import { toSourceMark } from "./edge-fields";
import { FormulaInfo } from "./formula-info";
import { Announcements, CompactHealthCard } from "./health-card";
import { splitFigure } from "./inspector-header";
import { NodeHeader } from "./node-header";
import { placeOnGrid, SECTION_HEADING, toSectionItems } from "./node-layout";
import { NodeName, useNameEditing } from "./node-name";
import { NodeOwners } from "./node-owners";
import { buildNodeReadings } from "./node-readings";
import { NodeStatusSection } from "./node-status";
import { NotesFieldBody } from "./notes-field-body";
import { ObservedSection } from "./observed-figures";
import { isParamPair, ParamLine, ParamPairLine } from "./param-field";
import { RateLimitField } from "./rate-limit-field";
import { buildCostSource, buildReadingSources, OfferedRows } from "./reading-sources";
import { ResilienceSection } from "./resilience-section";
import { SelectionActionsMenu } from "./selection-actions-menu";
import {
  LineInput,
  LinePart,
  SettingGrid,
  SettingGroup,
  SettingLine,
  toMarkedLabel,
} from "./setting-line";
import { describeRateLimit, formatUtilisationReading, STATUS_LABEL } from "./status";
import { useBlastRadius } from "./use-blast-radius";
import { useHealthCells } from "./use-health-cells";

import type { ChosenSource } from "./figure-source";
import type { SettingItem } from "./node-layout";
import type { ParamFigure, ParamValue } from "./param-field";
import type { NodeInstance } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition, Param } from "kzkt/registry/component";
import type { NodeState } from "kzkt/simulation/output";
import type { ReactNode } from "react";

interface NodePanelProps {
  node: NodeInstance;
  component: ComponentDefinition;
  state: NodeState | undefined;
}

interface NodeGroupProps {
  node: NodeInstance;
  component: ComponentDefinition;
}

interface FleetGroupProps extends NodeGroupProps {
  /** The settings of the whole node, after its replicas. */
  items: readonly SettingItem[];
  /** What the fleet runs and costs now, after its settings. */
  figures: readonly FleetFigureWords[];
}

interface FleetFigureWords {
  label: string;
  /** With its unit: "5 replicas", "12 units". */
  value: string;
  /** A mark after the label, as how good the cost weight is. */
  mark?: ReactNode;
  /** The label as a dotted name, which opens why the figure is what it is. */
  source?: ReactNode;
}

interface SettingCellsProps extends NodeGroupProps {
  items: readonly SettingItem[];
}

interface NoteGroupProps {
  node: NodeInstance;
  spec: Param;
}

/**
 * The ceiling a fleet gets when autoscaling is switched on.
 *
 * Turning it on has to write a number, because `maxReplicas` is required —
 * "an autoscaler with no ceiling is not a thing anyone deploys". Four times the
 * floor is as arbitrary as the insertion default of `replicas: 1` and is
 * defended the same way: it is a starting point the user can see and change,
 * not a claim. `+ 1` so a fleet of zero still gets a ceiling above its floor.
 */
/** Every component has an error rate of its own, and it closes the Performance group. */
const OWN_ERROR_RATE_KEY = "errorRate";

const openingCeiling = (replicas: number): number => Math.max(replicas * 4, replicas + 1);

export function NodePanel({ node, component, state }: NodePanelProps) {
  /*
   * How good the cost weight is, read by the capacity field's own name. `costUnits` has no param and no
   * `SolverField`, so no design can override it, and here it is unconditionally the figure of the
   * registry.
   */
  const costTier = toTermSoftTier(component, "costUnits");

  // This component's own limits, the ones `node-state.ts` reads (A79).
  const shedAbove = component.baseline.shedAbove ?? 1;
  const utilisationReading = state ? formatUtilisationReading(state.utilisation, shedAbove) : "";
  const statusReading =
    state?.status === "limited"
      ? `${formatErrorRate(getRefusedShare(state))} refused`
      : utilisationReading;
  // A component that states neither a rate nor a pool has no ceiling, as a third-party API.
  const hasCeiling =
    component.baseline.replicaCapacityRps !== undefined ||
    component.baseline.concurrency !== undefined;
  const rateLimitCaption =
    node.rateLimitRps === undefined ? "" : describeRateLimit(node.rateLimitRps);
  const isSource = component.archetype === "client";
  // A node with no capacity has none to lose, and asks nothing.
  const hasCapacityToLose = (component.baseline.replicaCapacityRps ?? 0) > 0;
  const blastRadiusWork = useBlastRadius(hasCapacityToLose ? node.id : undefined);
  const title = node.label ?? component.title;
  const nameEditing = useNameEditing(node);
  const nameProps = { editing: nameEditing, title, placeholder: component.title };
  const wholeName = <NodeName {...nameProps} size="whole" />;
  const compactName = <NodeName {...nameProps} size="compact" />;
  const actionsMenu = <SelectionActionsMenu />;
  const componentGuess = <ComponentGuess node={node} nodeName={title} />;
  const owners = <NodeOwners node={node} />;
  const componentLine = <ComponentLine component={component} tag={componentGuess} end={owners} />;

  const compactStatusReading =
    state?.status === "limited"
      ? statusReading
      : formatUtilisation(state?.utilisation ?? 0, shedAbove);
  const buildUtilisationName = (label: string): ReactNode =>
    state?.derivation ? (
      <FormulaInfo
        subject="Formula for utilisation"
        label={label}
        after={<OfferedRows state={state} />}
        formula={{
          derivation: state.derivation,
          resultUnit: "percent",
          component,
          statedParams: node.params,
        }}
      />
    ) : (
      label
    );

  const isAnsweringNothing = state !== undefined && hasNoAnswers(state);
  const solution = useSolution();
  const { design, workload } = useSolveInput();
  const errorSources = findErrorSources(node.id, { design, workload }, solution);
  const cause =
    state &&
    findNodeCause({
      state,
      edges: design.edges,
      shedAbove,
      mainErrorSource: errorSources.main,
    });
  const hasSources = state !== undefined && !hasNoAnswers(state);
  const readings =
    state &&
    buildNodeReadings(component.archetype, state, {
      ...(hasSources && {
        sources: buildReadingSources({
          node,
          component,
          state,
          cause,
          errorSources,
          waitSources: findWaitSources(node.id, design, solution),
        }),
      }),
    });
  const failedShare =
    state && isFailingBehindItsStatus(state) ? formatErrorRate(state.errorRate) : undefined;
  const { cells: healthCells } = useHealthCells({
    nodeId: node.id,
    status: state?.status ?? "idle",
    statusLabel: state ? STATUS_LABEL[state.status] : "",
    statusValue: statusReading,
    compactStatusValue: compactStatusReading,
    limits: {
      utilisation: state?.utilisation ?? 0,
      shedAbove: shedAbove < 1 ? shedAbove : undefined,
      rateLimitNote: rateLimitCaption || undefined,
    },
    hasNoAnswers: isAnsweringNothing,
    failedShare,
    cause,
    blastRadius: blastRadiusWork,
  });
  // A client is where the traffic enters: it has no capacity to run out of and takes nothing with it.
  const hasCard = state !== undefined && !isSource;
  const nowCell = healthCells.find((cell) => cell.kind === "now");
  const laterCells = healthCells.filter((cell) => cell.kind !== "now");
  // A node that is down or has no traffic has nothing to look ahead at, and one with no capacity
  // of its own has no limit for more traffic to reach.
  const hasResilience = hasCard && hasCeiling && state.status !== "down" && state.status !== "idle";
  const noteSpecs = component.params.filter((spec) => spec.kind === "text");
  const settingItems = toSettingItems(component, node);
  const fleetItems = toSectionItems(component, settingItems, "node");
  const performanceItems = toSectionItems(component, settingItems, "replica");
  // A client is a crowd and a third-party API is someone else's fleet: their replicas move no figure.
  const hasFleet = !isSource && component.fixedReplicas !== true;
  const runningFigure: FleetFigureWords[] =
    state && node.autoscale
      ? [{ label: "Running", value: `${formatCount(state.replicas)} replicas` }]
      : [];
  const costFigure: FleetFigureWords[] = state
    ? [
        {
          label: "Cost",
          value: formatCostUnits(state.costUnits),
          mark: costTier && <ConfidenceMark {...costTier} />,
          source: buildCostSource({ node, state }),
        },
      ]
    : [];
  const fleetFigures = [...runningFigure, ...costFigure];

  return (
    <div className="flex flex-col">
      <NodeHeader
        title={title}
        name={wholeName}
        compactName={compactName}
        actions={actionsMenu}
        subtitle={componentLine}
        status={
          state &&
          nowCell && (
            <NodeStatusSection
              node={node}
              component={component}
              state={state}
              now={nowCell}
              readings={readings?.all ?? []}
              shedAbove={shedAbove}
              hasCeiling={hasCeiling}
              buildUtilisationName={buildUtilisationName}
            />
          )
        }
        compactCard={hasCard && <CompactHealthCard cells={healthCells} />}
        compactReadings={readings?.compact ?? []}
      />
      {hasCard && <Announcements cells={healthCells} />}

      {hasResilience && (
        <>
          <Separator />
          <ResilienceSection cells={laterCells} />
        </>
      )}

      {isSource && (
        <>
          <Separator />
          <ClientTrafficSection nodeId={node.id} />
        </>
      )}

      {hasFleet && (
        <>
          <Separator />
          <FleetGroup node={node} component={component} items={fleetItems} figures={fleetFigures} />
        </>
      )}
      {performanceItems.length > 0 && (
        <>
          <Separator />
          <SettingGroup
            heading={SECTION_HEADING.replica}
            {...(hasFleet && { subtitle: "per replica" })}
          >
            <SettingGrid columns={6}>
              <SettingCells node={node} component={component} items={performanceItems} />
            </SettingGrid>
          </SettingGroup>
        </>
      )}
      {noteSpecs.map((spec) => (
        <Fragment key={spec.key}>
          <Separator />
          <NoteGroup node={node} spec={spec} />
        </Fragment>
      ))}

      <Separator />
      <NodeNotesField node={node} />

      {/* A client is where the traffic enters. It has no figure to compare. */}
      {component.archetype !== "client" && (
        <>
          <Separator />
          <ObservedSection node={node} component={component} state={state} />
        </>
      )}
    </div>
  );
}

/** Free text that travels with the design. No figure reads it, and the board does not draw it. */
function NodeNotesField({ node }: { node: NodeInstance }) {
  const store = useDesignStore();
  const { text, setText } = useTextBuffer(node.notes ?? "");

  const commit = (raw: string): void => {
    setText(raw);

    const notes = raw.trim();
    const command =
      notes === ""
        ? ({ op: "unsetNodeNotes", nodeId: node.id } as const)
        : ({ op: "setNodeNotes", nodeId: node.id, notes } as const);

    store.getState().dispatch(command, notes === "" ? "cleared notes" : "edited notes", {
      coalesceKey: `notes:${node.id}`,
    });
  };

  return (
    <div className="p-4">
      <NotesFieldBody text={text} onChange={commit} />
    </div>
  );
}

/**
 * One setting of a node, and the commands that its field dispatches.
 *
 * `value` is what the design states. Absent means that the registry default is
 * in force: the resolved value here would make each field look set, and the
 * next write would put a default into a design that must stay sparse.
 */
/** The p50 and p99 of one time share a line, so a group's figures are lines of one or two. */
const toParamLines = (specs: readonly Param[]): (Param | readonly [Param, Param])[] =>
  specs.reduce<(Param | readonly [Param, Param])[]>((lines, spec, index) => {
    const previous = specs[index - 1];
    if (previous !== undefined && isParamPair(previous, spec)) return lines;

    const next = specs[index + 1];
    return [
      ...lines,
      next !== undefined && isParamPair(spec, next) ? ([spec, next] as const) : spec,
    ];
  }, []);

/** The figures in the registry's order, the error rate last, then the rate limit where it can be stated. */
const toSettingItems = (component: ComponentDefinition, node: NodeInstance): SettingItem[] => {
  const figureSpecs = component.params.filter((spec) => spec.kind !== "text");
  const orderedSpecs = [
    ...figureSpecs.filter((spec) => spec.key !== OWN_ERROR_RATE_KEY),
    ...figureSpecs.filter((spec) => spec.key === OWN_ERROR_RATE_KEY),
  ];
  const isPerRequestClass =
    node.rateLimitRps !== undefined && isByRequestClassWrapped(node.rateLimitRps);
  return [
    ...toParamLines(orderedSpecs).map((line): SettingItem =>
      isPairLine(line) ? { kind: "pair", specs: line } : { kind: "figure", spec: line },
    ),
    ...(component.canStateRateLimit === true
      ? [{ kind: "rate-limit", isPerRequestClass } as const]
      : []),
  ];
};

function SettingCells({ node, component, items }: SettingCellsProps) {
  const store = useDesignStore();
  const toFigure = (spec: Param): ParamFigure => buildParamFigure(store, node, component, spec);
  return placeOnGrid(items).map(({ item, columnClassName }) => {
    if (item.kind === "rate-limit")
      return <RateLimitField key="rate-limit" node={node} columnClassName={columnClassName} />;
    if (item.kind === "pair") {
      const pair = [toFigure(item.specs[0]), toFigure(item.specs[1])] as const;
      return (
        <ParamPairLine key={item.specs[0].key} figures={pair} columnClassName={columnClassName} />
      );
    }
    const figure = toFigure(item.spec);
    return <ParamLine key={item.spec.key} figure={figure} columnClassName={columnClassName} />;
  });
}

const isPairLine = (line: Param | readonly [Param, Param]): line is readonly [Param, Param] =>
  Array.isArray(line);

/** A note is words for the people who read the design. It is not a figure, so it has no source. */
function NoteGroup({ node, spec }: NoteGroupProps) {
  const store = useDesignStore();
  const value = node.params?.[spec.key];
  const placeholder = spec.kind === "text" ? (spec.placeholder ?? "") : "";
  const rows = spec.kind === "text" && spec.multiline === true ? 3 : 1;

  return (
    <SettingGroup heading={spec.label}>
      <Textarea
        aria-label={spec.label}
        rows={rows}
        placeholder={placeholder}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => {
          store
            .getState()
            .dispatch(
              { op: "setParam", nodeId: node.id, key: spec.key, value: event.target.value },
              `set ${spec.label}`,
              { coalesceKey: `param:${node.id}:${spec.key}` },
            );
        }}
      />
    </SettingGroup>
  );
}

const buildParamFigure = (
  store: ReturnType<typeof useDesignStore>,
  node: NodeInstance,
  component: ComponentDefinition,
  spec: Param,
): ParamFigure => {
  const value = node.params?.[spec.key];
  const provenance = node.provenance?.[spec.key]?.source;
  const confidence = provenance === undefined ? toSoftTier(component, spec, value) : undefined;
  const typing = { coalesceKey: `param:${node.id}:${spec.key}` };
  const returnToDefault: Command = { op: "unsetParam", nodeId: node.id, key: spec.key };
  const returnLabel = `returned ${spec.label} to its default`;

  const write = (next: ParamValue): void => {
    store
      .getState()
      .dispatch(
        { op: "setParam", nodeId: node.id, key: spec.key, value: next },
        `set ${spec.label}`,
        typing,
      );
  };

  const clear = (): void => {
    if (value === undefined && provenance === undefined) return;
    store.getState().dispatch(returnToDefault, returnLabel, typing);
  };

  const changeSource = (source: ChosenSource): void => {
    const field = { nodeId: node.id, field: spec.key };

    if (source === "measured") {
      store
        .getState()
        .dispatch({ op: "setProvenance", ...field, source }, `marked ${spec.label} as measured`);
    } else if (source === "stated") {
      store
        .getState()
        .dispatch({ op: "unsetProvenance", ...field }, `removed the source of ${spec.label}`);
    } else {
      store.getState().dispatch(returnToDefault, returnLabel);
    }
  };

  return {
    spec,
    value,
    provenance,
    confidence,
    onChange: write,
    onClear: clear,
    onSourceChange: changeSource,
  };
};

/** A figure of the fleet that the solve gives, beside the fields that set it. */
function FleetFigure({ label, value, mark, source }: FleetFigureWords) {
  const { figure, unit } = splitFigure(value);

  return (
    <div data-slot="fleet-figure" className="col-span-2 flex min-w-0 flex-col gap-1.5">
      <span className="flex items-baseline gap-1 text-xs text-muted-foreground [&_svg]:size-3">
        {source ?? label}
        {mark}
      </span>
      <span className="whitespace-nowrap">
        <span className="font-mono text-base text-foreground tabular-nums">{figure}</span>
        {unit && <span className="ml-1 text-sm text-muted-foreground-subtle">{unit}</span>}
      </span>
    </div>
  );
}

function FleetGroup({ node, component, items, figures }: FleetGroupProps) {
  const store = useDesignStore();
  const policy = node.autoscale;
  const replicasId = useId();
  const ceilingId = useId();
  const holdId = useId();

  const ceiling = useTextBuffer(policy === undefined ? "" : policy.maxReplicas.toString());
  const hold = useTextBuffer(
    policy?.targetUtilisation === undefined
      ? ""
      : Math.round(policy.targetUtilisation * 100).toString(),
  );

  const write = (next: NodeInstance["autoscale"], label: string): void => {
    store
      .getState()
      .dispatch(
        next === undefined
          ? ({ op: "unsetAutoscale", nodeId: node.id } as const)
          : ({ op: "setAutoscale", nodeId: node.id, autoscale: next } as const),
        label,
        { coalesceKey: `autoscale:${node.id}` },
      );
  };

  // The unit hides while the placeholder shows, so the placeholder carries it.
  const holdPlaceholder = Math.round(DEFAULT_AUTOSCALE_TARGET * 100).toString();

  // Typed here or stepped on the card: both write the same command, and the
  // buffer follows the card's steps.
  const replicas = useTextBuffer(node.replicas.toString());
  const commitReplicas = (raw: string): void => {
    replicas.setText(raw);
    const count = Number.parseInt(raw, 10);
    if (!Number.isInteger(count) || count < 1 || count === node.replicas) return;

    store
      .getState()
      .dispatch(
        { op: "setReplicas", nodeId: node.id, replicas: count },
        `scaled to ${String(count)}`,
        {
          coalesceKey: `replicas:${node.id}`,
        },
      );
  };
  const replicasSource = node.provenance?.replicas?.source;
  const replicasMark = toSourceMark(replicasSource);
  const replicasLabel = toMarkedLabel("Replicas", replicasMark);
  const confirmReplicas = (): void => {
    store
      .getState()
      .dispatch(
        { op: "unsetProvenance", nodeId: node.id, field: "replicas" },
        "confirmed the replicas",
      );
  };
  const toggle = (checked: boolean): void => {
    if (!checked) {
      write(undefined, "fixed the fleet");
      return;
    }

    const maxReplicas = openingCeiling(node.replicas);
    ceiling.setText(maxReplicas.toString());
    write({ maxReplicas }, `autoscales to ×${maxReplicas.toString()}`);
  };

  const commitCeiling = (raw: string): void => {
    ceiling.setText(raw);
    if (policy === undefined) return;

    // A half-typed number is not an edit. The buffer keeps what was typed; the
    // document only moves when it parses to a fleet.
    const maxReplicas = Number.parseInt(raw, 10);
    if (!Number.isInteger(maxReplicas) || maxReplicas < 1) return;

    write({ ...policy, maxReplicas }, `autoscales to ×${maxReplicas.toString()}`);
  };

  const commitHold = (raw: string): void => {
    hold.setText(raw);
    if (policy === undefined) return;

    if (raw.trim() === "") {
      const { targetUtilisation, ...withoutTarget } = policy;
      write(withoutTarget, "holds at the default");
      return;
    }

    const percent = Number.parseFloat(raw);
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) return;

    write({ ...policy, targetUtilisation: percent / 100 }, `holds at ${percent.toString()}%`);
  };

  const isAutoscaled = policy !== undefined;
  const replicasHelp = isAutoscaled
    ? "How many copies of it run before the scaler adds any."
    : "How many copies of it run. A fixed fleet answers a spike by shedding, and its bill does not move with traffic.";
  const replicasAbout = {
    name: "Replicas",
    help: replicasHelp,
    ...(replicasSource && {
      source: { source: replicasSource, offered: ["stated"] as const, onChoose: confirmReplicas },
    }),
  };
  const ceilingAbout = {
    name: "Max replicas",
    help: `The most replicas the scaler may run. Below ${String(node.replicas)}, the scaler keeps the ${String(node.replicas)} that run now.`,
  };
  const holdAbout = [
    {
      name: "Scales to hold",
      help: "The utilisation it scales to keep. Empty holds at the default.",
    },
  ];
  const lineAbout = isAutoscaled ? [replicasAbout, ceilingAbout] : [replicasAbout];
  const scalesSwitch = (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      Autoscales
      <Switch checked={isAutoscaled} onCheckedChange={toggle} />
    </label>
  );
  const replicasField = (
    <LineInput
      id={replicasId}
      inputMode="numeric"
      className="font-mono"
      value={replicas.text}
      onChange={(event) => {
        commitReplicas(event.target.value);
      }}
    />
  );

  return (
    <SettingGroup heading={SECTION_HEADING.node} action={scalesSwitch}>
      <SettingGrid columns={6}>
        <SettingLine
          label={replicasLabel}
          htmlFor={replicasId}
          about={lineAbout}
          labelPlacement="above"
          columnClassName={isAutoscaled ? "col-span-4" : "col-span-2"}
        >
          {isAutoscaled ? (
            <div className="flex min-w-0 gap-3">
              <LinePart index={0}>
                <LineInput
                  id={replicasId}
                  inputMode="numeric"
                  className="font-mono"
                  unit="min"
                  value={replicas.text}
                  onChange={(event) => {
                    commitReplicas(event.target.value);
                  }}
                />
              </LinePart>
              <LinePart index={1}>
                <LineInput
                  id={ceilingId}
                  inputMode="numeric"
                  className="font-mono"
                  aria-label="Max replicas"
                  unit="max"
                  value={ceiling.text}
                  onChange={(event) => {
                    commitCeiling(event.target.value);
                  }}
                />
              </LinePart>
            </div>
          ) : (
            replicasField
          )}
        </SettingLine>
        {isAutoscaled && (
          <SettingLine
            label="Scales to hold"
            htmlFor={holdId}
            about={holdAbout}
            labelPlacement="above"
            columnClassName="col-span-2"
          >
            <LineInput
              id={holdId}
              inputMode="numeric"
              className="font-mono"
              unit="% util"
              unitName="% utilisation"
              isUnitShownWithPlaceholder
              placeholder={holdPlaceholder}
              value={hold.text}
              onChange={(event) => {
                commitHold(event.target.value);
              }}
            />
          </SettingLine>
        )}
        <SettingCells node={node} component={component} items={items} />
        {figures.map((figure) => (
          <FleetFigure key={figure.label} {...figure} />
        ))}
      </SettingGrid>
    </SettingGroup>
  );
}
