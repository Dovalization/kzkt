"use client";

import { Fragment, useEffect, useId, useRef } from "react";

import { getEffectiveOwners } from "kzkt/design/owners";
import { CATEGORY_LABELS } from "kzkt/registry/component";
import { getRefusedShare } from "kzkt/simulation/refused-share";
import { DEFAULT_AUTOSCALE_TARGET } from "kzkt/simulation/solver/node";

import { PLACEMENT_FOCUS_ATTRIBUTE } from "@/board/interaction/keyboard-controls";
import { hasNoAnswers } from "@/board/node-figures";
import { SectionHeading } from "@/components/ui/section-heading";
import { Separator } from "@/components/ui/separator";
import { useSidebarIfProvided } from "@/components/ui/sidebar";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatErrorRate, formatRps, formatUtilisation } from "@/shared/lib/format";

import { useDesign, useDesignStore } from "../design-provider";
import { useInteraction, useInteractionStore } from "../interaction-provider";
import { useTextBuffer } from "../use-text-buffer";
import { ClientTrafficSection } from "./client-traffic-section";
import { ComponentField } from "./component-field";
import { ConfidenceMark, toSoftTier, toTermSoftTier } from "./confidence-mark";
import { FormulaInfo } from "./formula-info";
import { CompactHealthCard, HealthCard } from "./health-card";
import { NodeHeader } from "./node-header";
import { buildNodeReadings } from "./node-readings";
import { ObservedSection } from "./observed-figures";
import { OwnersField } from "./owners-field";
import { isParamPair, ParamLine, ParamPairLine } from "./param-field";
import { RateLimitField } from "./rate-limit-field";
import { LineInput, LinePart, SettingGroup, SettingLine } from "./setting-line";
import { describeRateLimit, formatUtilisationReading, STATUS_LABEL } from "./status";
import { useBlastRadius } from "./use-blast-radius";
import { useHealthCells } from "./use-health-cells";

import type { ChosenSource } from "./figure-source";
import type { ParamFigure, ParamValue } from "./param-field";
import type { NodeInstance } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition, Param } from "kzkt/registry/component";
import type { NodeState } from "kzkt/simulation/output";

interface NodePanelProps {
  node: NodeInstance;
  component: ComponentDefinition;
  state: NodeState | undefined;
}

interface NodeNameFieldProps {
  node: NodeInstance;
  component: ComponentDefinition;
}

interface FleetGroupProps {
  node: NodeInstance;
  canScale: boolean;
}

interface NodeGroupProps {
  node: NodeInstance;
  component: ComponentDefinition;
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
  // What the fleet dropped of what its limit let in. The limit's refusals are the status reading's.
  const admittedRps = state ? (state.rateLimit?.conformingRps ?? state.offeredRps) : 0;
  const shedByTheFleet =
    state && admittedRps > 0 ? Math.max(0, admittedRps - state.throughputRps) / admittedRps : 0;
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
  const category = CATEGORY_LABELS[component.category];
  // The kind of component, when the heading is a name of the user's rather than the kind itself.
  const subtitle = title === component.title ? category : `${component.title} · ${category}`;

  const compactStatusReading =
    state?.status === "limited"
      ? statusReading
      : formatUtilisation(state?.utilisation ?? 0, shedAbove);
  // Each figure opens its own formula: the status the utilisation one, the pool's rate the pool one.
  const poolFormulaInfo = state?.ceilingDerivation && (
    <FormulaInfo
      subject="Formula for the rate the pool serves"
      formula={{
        derivation: state.ceilingDerivation,
        resultUnit: "rps",
        component,
        statedParams: node.params,
      }}
    />
  );
  const utilisationFormulaInfo = state?.derivation && (
    <FormulaInfo
      subject="Formula for utilisation"
      formula={{
        derivation: state.derivation,
        resultUnit: "percent",
        component,
        statedParams: node.params,
      }}
    />
  );
  const readings = state
    ? buildNodeReadings(component.archetype, state, {
        shedByTheFleet,
        costMark: costTier && <ConfidenceMark {...costTier} />,
        ...(state.ceilingDerivation && {
          servesUp: {
            value: `${formatRps(state.ceilingDerivation.result)} rps`,
            info: poolFormulaInfo,
          },
        }),
        ...(state.status === "limited" && {
          shedNote: `Not counted here: the ${formatErrorRate(getRefusedShare(state))} that the rate limit refused.`,
        }),
      })
    : undefined;

  const isAnsweringNothing = state !== undefined && hasNoAnswers(state);
  const { cells: healthCells } = useHealthCells({
    nodeId: node.id,
    status: state?.status ?? "idle",
    statusLabel: state ? STATUS_LABEL[state.status] : "",
    statusValue: statusReading,
    compactStatusValue: compactStatusReading,
    limits: {
      utilisation: state?.utilisation ?? 0,
      shedAbove: shedAbove < 1 ? shedAbove : undefined,
      hasCeiling,
      rateLimitNote: rateLimitCaption || undefined,
    },
    hasNoAnswers: isAnsweringNothing,
    blastRadius: blastRadiusWork,
  });
  // A client is where the traffic enters: it has no capacity to run out of and takes nothing with it.
  const hasCard = state !== undefined && !isSource;
  const noteSpecs = component.params.filter((spec) => spec.kind === "text");
  const hasPerformance =
    component.params.some((spec) => spec.kind !== "text") || component.canStateRateLimit === true;

  return (
    <div className="flex flex-col">
      <NodeHeader
        title={title}
        subtitle={subtitle}
        card={hasCard && <HealthCard cells={healthCells} info={utilisationFormulaInfo} />}
        compactCard={hasCard && <CompactHealthCard cells={healthCells} />}
        readings={readings?.all ?? []}
        compactReadings={readings?.compact ?? []}
      />

      {isSource && (
        <>
          <Separator />
          <ClientTrafficSection nodeId={node.id} />
        </>
      )}

      <Separator />
      <SettingGroup>
        <NodeNameField node={node} component={component} />
        <ComponentField node={node} component={component} />
      </SettingGroup>
      {/* A client is a crowd with no capacity, so its count of replicas moves no figure. */}
      {!isSource && (
        <>
          <Separator />
          <FleetGroup node={node} canScale={component.fixedReplicas !== true} />
        </>
      )}
      {hasPerformance && (
        <>
          <Separator />
          <PerformanceGroup node={node} component={component} />
        </>
      )}
      {noteSpecs.map((spec) => (
        <Fragment key={spec.key}>
          <Separator />
          <NoteGroup node={node} spec={spec} />
        </Fragment>
      ))}

      <Separator />
      <NodeOwnersField node={node} />
      <Separator />
      <NodeNotesField node={node} />

      {/* A client is where the traffic enters. It has no figure to compare. */}
      {component.archetype !== "client" && (
        <>
          <Separator />
          <ObservedSection node={node} state={state} />
        </>
      )}

      {component.caveats && component.caveats.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-1 p-4">
            <SectionHeading className="mb-1">Limits</SectionHeading>
            {component.caveats.map((claim) => (
              <p key={claim} className="text-sm leading-relaxed text-muted-foreground">
                {claim}
              </p>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

const NODE_OWNERS_EMPTY_TEXT =
  "No owners of its own. It takes the owners of the nearest group that names some.";

function NodeOwnersField({ node }: { node: NodeInstance }) {
  const store = useDesignStore();
  const groups = useDesign((state) => state.design.groups);
  const effective = getEffectiveOwners(node.id, node.owners ?? [], groups ?? []);
  const inherited =
    effective.inheritedFrom === undefined
      ? undefined
      : { owners: effective.owners, groupLabel: effective.inheritedFrom.label };

  const writeOwners = (owners: string[], label: string) => {
    const command =
      owners.length === 0
        ? ({ op: "unsetNodeOwners", nodeId: node.id } as const)
        : ({ op: "setNodeOwners", nodeId: node.id, owners } as const);
    store.getState().dispatch(command, label);
  };

  return (
    <OwnersField
      owners={node.owners ?? []}
      emptyText={NODE_OWNERS_EMPTY_TEXT}
      {...(inherited === undefined ? {} : { inherited })}
      onChange={writeOwners}
    />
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
    <section className="flex flex-col gap-2 p-4">
      <label className="flex flex-col gap-2">
        <SectionHeading as="span">Notes</SectionHeading>
        <Textarea
          value={text}
          rows={3}
          placeholder="Where a figure came from, what to check"
          onChange={(event) => {
            commit(event.target.value);
          }}
        />
      </label>
      <span className="text-xs text-muted-foreground-subtle">
        Saved with the design. The model does not read them.
      </span>
    </section>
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

function PerformanceGroup({ node, component }: NodeGroupProps) {
  const store = useDesignStore();
  const figureSpecs = component.params.filter((spec) => spec.kind !== "text");
  // The component's own figures, then its error rate, which every component has.
  const orderedSpecs = [
    ...figureSpecs.filter((spec) => spec.key !== OWN_ERROR_RATE_KEY),
    ...figureSpecs.filter((spec) => spec.key === OWN_ERROR_RATE_KEY),
  ];
  const toFigure = (spec: Param): ParamFigure => buildParamFigure(store, node, component, spec);
  const lines = toParamLines(orderedSpecs).map((line) =>
    isPairLine(line)
      ? { key: line[0].key, pair: [toFigure(line[0]), toFigure(line[1])] as const }
      : { key: line.key, figure: toFigure(line) },
  );

  return (
    <SettingGroup heading="Performance">
      {lines.map((line) =>
        "pair" in line ? (
          <ParamPairLine key={line.key} figures={line.pair} />
        ) : (
          <ParamLine key={line.key} figure={line.figure} />
        ),
      )}
      {component.canStateRateLimit === true && <RateLimitField node={node} />}
    </SettingGroup>
  );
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

function NodeNameField({ node, component }: NodeNameFieldProps) {
  const store = useDesignStore();
  const interaction = useInteractionStore();
  const { text, setText } = useTextBuffer(node.label ?? "");
  const nameInputRef = useRef<HTMLInputElement>(null);
  const nameInputId = useId();
  const isNameFocusRequested = useInteraction((state) => state.nameFocusNodeId === node.id);
  const sidebar = useSidebarIfProvided();
  // A closed inspector stays mounted off screen, and a field there would take the keys unseen.
  const isInspectorShown =
    sidebar === null || (sidebar.isMobile ? sidebar.openMobile : sidebar.open);

  useEffect(() => {
    if (!isNameFocusRequested) return;

    interaction.getState().clearNameFocus();
    const input = nameInputRef.current;
    if (!isInspectorShown || !input) return;

    input.focus();
    input.setAttribute(PLACEMENT_FOCUS_ATTRIBUTE, "");
  }, [isNameFocusRequested, isInspectorShown, interaction]);

  const releasePlacementFocus = (): void => {
    nameInputRef.current?.removeAttribute(PLACEMENT_FOCUS_ATTRIBUTE);
  };

  const commit = (raw: string): void => {
    releasePlacementFocus();
    setText(raw);

    const named = raw.trim();
    const command =
      named === ""
        ? ({ op: "unsetNodeLabel", nodeId: node.id } as const)
        : ({ op: "setNodeLabel", nodeId: node.id, label: named } as const);

    // Coalesced per node, so typing a name is one undo step rather than one per
    // keystroke — `ParamField`'s bargain, for the same reason.
    store.getState().dispatch(command, named === "" ? "cleared name" : `named ${named}`, {
      coalesceKey: `label:${node.id}`,
    });
  };

  const about = [
    {
      name: "Name",
      help: `What this node is called on the board. Empty falls back to ${component.title}.`,
    },
  ];

  return (
    <SettingLine label="Name" htmlFor={nameInputId} about={about}>
      <LineInput
        ref={nameInputRef}
        id={nameInputId}
        value={text}
        placeholder={component.title}
        onChange={(event) => {
          commit(event.target.value);
        }}
        onBlur={releasePlacementFocus}
      />
    </SettingLine>
  );
}

function FleetGroup({ node, canScale }: FleetGroupProps) {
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
  const holdPlaceholder = `${Math.round(DEFAULT_AUTOSCALE_TARGET * 100).toString()}% utilisation`;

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

  const isAutoscaled = canScale && policy !== undefined;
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
  // Fixed replicas have no capacity of the team's, so there is no load for a scaler to follow.
  const scalesSwitch = canScale && (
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
    <SettingGroup heading="Fleet" action={scalesSwitch}>
      <SettingLine label="Replicas" htmlFor={replicasId} about={lineAbout}>
        {isAutoscaled ? (
          <>
            <LinePart index={0}>{replicasField}</LinePart>
            <span aria-hidden className="text-sm text-muted-foreground">
              to
            </span>
            <LinePart index={1}>
              <LineInput
                id={ceilingId}
                inputMode="numeric"
                className="font-mono"
                aria-label="Max replicas"
                value={ceiling.text}
                onChange={(event) => {
                  commitCeiling(event.target.value);
                }}
              />
            </LinePart>
          </>
        ) : (
          replicasField
        )}
      </SettingLine>

      {isAutoscaled && (
        <SettingLine label="Scales to hold" htmlFor={holdId} about={holdAbout}>
          <LineInput
            id={holdId}
            inputMode="numeric"
            className="font-mono"
            unit="% utilisation"
            placeholder={holdPlaceholder}
            value={hold.text}
            onChange={(event) => {
              commitHold(event.target.value);
            }}
          />
        </SettingLine>
      )}
    </SettingGroup>
  );
}
