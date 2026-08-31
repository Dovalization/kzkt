"use client";

import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  capitaliseLabel,
  formatErrorRate,
  formatLatency,
  formatRps,
  formatUtilisation,
  shedFraction,
} from "@/shared/lib/format";

import { useDesignStore } from "../design-provider";
import { useTextBuffer } from "../use-text-buffer";
import { BlastRadius } from "./blast-radius";
import { DerivationPanel } from "./derivation-panel";
import { ParamField } from "./param-field";
import { Reading } from "./reading";
import { STATUS_LABEL } from "./status";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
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

export function NodePanel({ node, component, state }: NodePanelProps) {
  const store = useDesignStore();

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <h2 className="text-base">{node.label ?? component.name}</h2>
        <p className="text-sm text-muted-foreground">{component.category}</p>
      </header>

      <Separator />
      <section className="flex flex-col gap-3 p-4">
        <NodeNameField node={node} component={component} />
      </section>

      {state && (
        <>
          <Separator />
          <section className="flex flex-col gap-1 p-4">
            <Reading
              label={STATUS_LABEL[state.status]}
              value={formatUtilisation(state.utilisation)}
            />
            {/* Capitalised at the call site, not inside `Reading`. That component also renders
              the WHY panel's derivation terms, which are identifiers lifted out of the
              equation beside them — `RpsPerReplica` would stop matching
              `utilisation = offered / (replicas × rpsPerReplica)`. */}
            <Reading
              label={capitaliseLabel("offered")}
              value={`${formatRps(state.offeredRps)} rps`}
            />
            <Reading label={capitaliseLabel("p99")} value={formatLatency(state.latencyMs)} />
            {/* Shed and queue depth live here rather than on the face: the two
              bottom slots hold two numbers and these lost the priority contest.
              Both were computed on every solve and displayed NOWHERE before
              this — a node dropping 40% of its traffic said so on no surface. */}
            <Reading label={capitaliseLabel("shed")} value={formatErrorRate(shedFraction(state))} />
            <Reading label={capitaliseLabel("queued")} value={formatRps(state.queueDepth)} />
          </section>
        </>
      )}

      {component.params.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-3 p-4">
            {component.params.map((spec) => (
              <ParamField
                key={spec.key}
                spec={spec}
                // Absent means the registry default is in force. Passing the
                // resolved value instead would make every field look "set", and
                // the next write would densify a design that is meant to stay
                // sparse.
                value={node.params?.[spec.key]}
                provenance={node.provenance?.[spec.key]?.source}
                onChange={(value) => {
                  store
                    .getState()
                    .dispatch(
                      { op: "setParam", nodeId: node.id, key: spec.key, value },
                      `set ${spec.label}`,
                      { coalesceKey: `param:${node.id}:${spec.key}` },
                    );
                }}
              />
            ))}
          </section>
        </>
      )}

      {state?.trace && <DerivationPanel derivation={state.trace} />}

      <BlastRadius node={node} hasCapacity={(component.capacity.rpsPerReplica ?? 0) > 0} />

      {component.caveats && component.caveats.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-1 p-4">
            <h3 className="text-sm tracking-wide text-muted-foreground uppercase">Does not</h3>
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
  const { text, setText } = useTextBuffer(node.label ?? "");

  const commit = (raw: string): void => {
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
        value={text}
        placeholder={component.name}
        onChange={(event) => {
          commit(event.target.value);
        }}
      />
      <span className="text-sm text-muted-foreground-subtle">
        What this node is called on the board. Empty falls back to {component.name}.
      </span>
    </label>
  );
}
