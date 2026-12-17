"use client";

import { useEffect, useRef } from "react";

import { CATEGORY_LABELS } from "kzkt/registry/component";
import { getRefusedShare } from "kzkt/simulation/refused-share";
import { DEFAULT_AUTOSCALE_TARGET } from "kzkt/simulation/solver/node";

import { PLACEMENT_FOCUS_ATTRIBUTE } from "@/board/interaction/keyboard-controls";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { SectionHeading } from "@/components/ui/section-heading";
import { Separator } from "@/components/ui/separator";
import { useSidebarIfProvided } from "@/components/ui/sidebar";
import {
  capitaliseLabel,
  formatCostUnits,
  formatCount,
  formatErrorRate,
  formatLatency,
  formatRps,
} from "@/shared/lib/format";

import { useDesignStore } from "../design-provider";
import { useInteraction, useInteractionStore } from "../interaction-provider";
import { useTextBuffer } from "../use-text-buffer";
import { BlastRadius } from "./blast-radius";
import { ComponentField } from "./component-field";
import { ConfidenceMark, toSoftTier, toTermSoftTier } from "./confidence-mark";
import { DerivationPanel } from "./derivation-panel";
import { FigureSourceMenu } from "./figure-source";
import { ObservedSection } from "./observed-figures";
import { OwnersField } from "./owners-field";
import { ParamField } from "./param-field";
import { PinnedReadings } from "./pinned-readings";
import { RateLimitField } from "./rate-limit-field";
import { Reading } from "./reading";
import { describeRateLimit, formatUtilisationReading, stateLimits, STATUS_LABEL } from "./status";

import type { ChosenSource } from "./figure-source";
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

interface FleetFieldProps {
  node: NodeInstance;
  canScale: boolean;
}

interface SourceReadingsProps {
  state: NodeState;
}

interface NodeParamFieldProps {
  node: NodeInstance;
  component: ComponentDefinition;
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
  const capacityCaption = hasCeiling ? stateLimits(shedAbove) : "";
  const rateLimitCaption =
    node.rateLimitRps === undefined ? "" : describeRateLimit(node.rateLimitRps);
  const limitsCaption = `${rateLimitCaption} ${capacityCaption}`.trim();
  const isSource = component.archetype === "client";
  const title = node.label ?? component.title;
  const category = CATEGORY_LABELS[component.category];
  // The kind of component, when the heading is a name of the user's rather than the kind itself.
  const subtitle = title === component.title ? category : `${component.title} · ${category}`;

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </header>

      {state && isSource && (
        <>
          <Separator />
          <SourceReadings state={state} />
        </>
      )}

      {state && !isSource && (
        <>
          <Separator />
          <PinnedReadings>
            <Reading label={STATUS_LABEL[state.status]} value={statusReading} />
            {limitsCaption && (
              <p className="text-xs text-muted-foreground-subtle">{limitsCaption}</p>
            )}
            {/* Capitalised at the call site, not inside `Reading`. That component also renders
              the WHY panel's derivation terms, which are identifiers lifted out of the
              equation beside them — `RpsPerReplica` would stop matching
              `utilisation = offered / (replicas × replicaCapacityRps)`. */}
            <Reading
              label={capitaliseLabel("offered")}
              value={`${formatRps(state.offeredRps)} rps`}
            />
            <Reading label="p99" value={formatLatency(state.latencyP99Ms)} />
            {/* The node's OWN queue, in the units the model carries it in.
              `queueingMs` was computed on every solve and displayed on no
              surface at all — the face's `call wait` row is the downstream half
              of the same split, so the one part of a node's latency that is
              this node's fault was the invisible one. A card could read
              `62.0ms` beside `Queued 0` while 17 of those milliseconds were
              this node's queue.

              Time rather than a count, deliberately: the model computes a wait
              and Little's Law would be a second derivation to get requests out
              of it. scope-simulation-audit N4. */}
            <Reading
              label={capitaliseLabel("in queue")}
              value={formatLatency(state.latencyP99BreakdownMs?.queueingMs ?? 0)}
            />
            {/* Shed and the backlog live here rather than on the face: the two
              bottom slots hold two numbers and these lost the priority contest.
              Both were computed on every solve and displayed NOWHERE before
              this — a node dropping 40% of its traffic said so on no surface. */}
            <Reading label={capitaliseLabel("shed")} value={formatErrorRate(shedByTheFleet)} />
            {state.status === "limited" && (
              <p className="text-xs text-muted-foreground-subtle">
                {`Not counted here: the ${formatErrorRate(getRefusedShare(state))} that the rate limit refused.`}
              </p>
            )}
            {/* `backlog`, not `queued`, and the rename is what makes the row
              above legible. `NodeState.backlog` is in-flight work past
              `concurrency` — the accept queue, which `Baseline` calls
              "bounded queue IN FRONT of the component". That is a different
              queue from the one a request waits in once admitted, and two
              adjacent rows both saying `queue` would have made the pair worse
              rather than better. */}
            <Reading label={capitaliseLabel("backlog")} value={formatCount(state.backlog)} />
            {/* The fleet's weight, not one replica's — `toCapacity` has already
              multiplied by `replicas`, so this moves when a scaler grows the
              node. Last in the section because it is the one figure here that
              is about what is provisioned rather than what is happening. */}
            <Reading
              label={capitaliseLabel("cost")}
              value={`${formatCostUnits(state.costUnits)} units`}
              mark={costTier && <ConfidenceMark {...costTier} />}
            />
          </PinnedReadings>
        </>
      )}

      {state?.derivation && (
        <DerivationPanel
          heading="Why"
          derivation={state.derivation}
          component={component}
          statedParams={node.params}
        />
      )}

      {state?.ceilingDerivation && (
        <DerivationPanel
          heading="Why it serves less"
          derivation={state.ceilingDerivation}
          component={component}
          statedParams={node.params}
        />
      )}

      <Separator />
      <section className="flex flex-col gap-3 p-4">
        <NodeNameField node={node} component={component} />
        <ComponentField node={node} component={component} />
      </section>
      {/* A client is a crowd with no capacity, so its count of replicas moves no figure. */}
      {!isSource && (
        <>
          <Separator />
          <section className="flex flex-col gap-3 p-4">
            <FleetField node={node} canScale={component.fixedReplicas !== true} />
          </section>
        </>
      )}
      {component.canStateRateLimit === true && (
        <>
          <Separator />
          <section className="flex flex-col gap-3 p-4">
            <RateLimitField node={node} />
          </section>
        </>
      )}

      {component.params.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-3 p-4">
            {component.params.map((spec) => (
              <NodeParamField key={spec.key} node={node} component={component} spec={spec} />
            ))}
          </section>
        </>
      )}

      <Separator />
      <NodeOwnersField node={node} />

      {/* A client is where the traffic enters. It has no figure to compare. */}
      {component.archetype !== "client" && (
        <>
          <Separator />
          <ObservedSection node={node} state={state} />
        </>
      )}

      <BlastRadius node={node} hasCapacity={(component.baseline.replicaCapacityRps ?? 0) > 0} />

      {component.caveats && component.caveats.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-1 p-4">
            <SectionHeading>Does not</SectionHeading>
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
      onChange={writeOwners}
    />
  );
}

/**
 * One setting of a node, and the commands that its field dispatches.
 *
 * `value` is what the design states. Absent means that the registry default is
 * in force: the resolved value here would make each field look set, and the
 * next write would put a default into a design that must stay sparse.
 */
function NodeParamField({ node, component, spec }: NodeParamFieldProps) {
  const store = useDesignStore();
  const value = node.params?.[spec.key];
  const provenance = node.provenance?.[spec.key]?.source;
  // A source from outside describes the figure, so the tier of the registry has
  // nothing left to rate.
  const confidence = provenance === undefined ? toSoftTier(component, spec, value) : undefined;
  // Typing is one undo step, and an emptied field is part of that typing.
  const typing = { coalesceKey: `param:${node.id}:${spec.key}` };
  const returnToDefault: Command = { op: "unsetParam", nodeId: node.id, key: spec.key };
  const returnLabel = `returned ${spec.label} to its default`;

  const write = (next: number | string | boolean): void => {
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

  return (
    <ParamField
      spec={spec}
      value={value}
      provenance={provenance}
      confidence={confidence}
      onChange={write}
      onClear={clear}
      onSourceChange={changeSource}
    />
  );
}

/**
 * The node's own name, over its component's.
 *
 * The component name is the PLACEHOLDER rather than the value, which is the
 * whole shape of this field: `label` is sparse like `params`, so showing the
 * resolved name in the box would make every node look named and the next
 * keystroke would write a default nobody chose into the document. Emptying it
 * clears the key instead of storing `""`.
 *
 * Its own component because `useTextBuffer` is a hook and this is the field's
 * state, not the panel's — a second selected node has a different buffer, which
 * the key on the panel already gives it.
 */
function NodeNameField({ node, component }: NodeNameFieldProps) {
  const store = useDesignStore();
  const interaction = useInteractionStore();
  const { text, setText } = useTextBuffer(node.label ?? "");
  const nameInputRef = useRef<HTMLInputElement>(null);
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

  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">Name</span>
      <Input
        ref={nameInputRef}
        value={text}
        placeholder={component.title}
        onChange={(event) => {
          commit(event.target.value);
        }}
        onBlur={releasePlacementFocus}
      />
      <span className="text-xs text-muted-foreground-subtle">
        What this node is called on the board. Empty falls back to {component.title}.
      </span>
    </label>
  );
}

/** What a source sends and what it sees come back. It has no capacity, so no usage, queue or shed. */
function SourceReadings({ state }: SourceReadingsProps) {
  const sends = `${formatRps(state.offeredRps)} rps`;
  const p99Label = capitaliseLabel("p99");
  const p99 = formatLatency(state.latencyP99Ms);
  const errorsLabel = capitaliseLabel("errors");
  const errors = formatErrorRate(state.errorRate);
  const inFlightLabel = capitaliseLabel("in flight");
  // A source has no concurrency limit, so its backlog is all it holds in flight.
  const inFlight = formatCount(state.backlog);

  return (
    <PinnedReadings>
      <Reading label="Sends" value={sends} />
      <Reading label={p99Label} value={p99} />
      <Reading label={errorsLabel} value={errors} />
      <Reading label={inFlightLabel} value={inFlight} />
      <p className="text-xs text-muted-foreground-subtle">
        The traffic control in the toolbar sets the rate it sends.
      </p>
    </PinnedReadings>
  );
}

/**
 * Whether this fleet answers load by growing, and how far it may go.
 *
 * Sparse the way `label` and `params` are: unticking removes the key rather than storing a policy meaning
 * "no". `targetUtilisation` goes further and stays absent unless typed, because writing the default in
 * would make every autoscaled node look deliberately tuned.
 */
function FleetField({ node, canScale }: FleetFieldProps) {
  const store = useDesignStore();
  const policy = node.autoscale;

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

  const holdPlaceholder = `${Math.round(DEFAULT_AUTOSCALE_TARGET * 100).toString()}%`;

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
  const replicasMark = replicasSource && (
    <FigureSourceMenu
      figure="Replicas"
      source={replicasSource}
      offered={["stated"]}
      onChoose={confirmReplicas}
    />
  );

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

  return (
    <fieldset className="flex flex-col gap-2">
      <SectionHeading as="legend">Fleet</SectionHeading>

      <div className="flex flex-col gap-1">
        <span className="flex items-center gap-1 text-sm text-muted-foreground">
          Replicas {replicasMark}
        </span>
        <Input
          aria-label="Replicas"
          inputMode="numeric"
          value={replicas.text}
          onChange={(event) => {
            commitReplicas(event.target.value);
          }}
        />
      </div>

      {/* Fixed replicas have no capacity of the team's, so there is no load for a scaler to follow. */}
      {canScale && (
        <>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={policy !== undefined} onCheckedChange={toggle} />
            <span className="text-foreground">Autoscales with load</span>
          </label>

          {policy === undefined ? (
            <span className="text-xs text-muted-foreground-subtle">
              A fixed fleet answers a spike by shedding, and its bill does not move with traffic.
            </span>
          ) : (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">Max replicas</span>
                <Input
                  inputMode="numeric"
                  value={ceiling.text}
                  onChange={(event) => {
                    commitCeiling(event.target.value);
                  }}
                />
                <span className="text-xs text-muted-foreground-subtle">
                  The most replicas the scaler may run. Below {node.replicas}, the scaler keeps the{" "}
                  {node.replicas} that run now.
                </span>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">Holds at</span>
                <Input
                  inputMode="numeric"
                  placeholder={holdPlaceholder}
                  value={hold.text}
                  onChange={(event) => {
                    commitHold(event.target.value);
                  }}
                />
                <span className="text-xs text-muted-foreground-subtle">
                  The utilisation it scales to keep. Empty holds at the default.
                </span>
              </label>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
