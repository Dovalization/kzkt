"use client";

import { Separator } from "@/components/ui/separator";
import {
  capitaliseLabel,
  formatErrorRate,
  formatLatency,
  formatRps,
  formatUtilisation,
  shedFractionOf,
} from "@/shared/lib/format";

import { useDesignStore } from "../design-provider";
import { BlastRadius } from "./blast-radius";
import { DerivationPanel } from "./derivation-panel";
import { ParamField } from "./param-field";
import { Readout } from "./readout";
import { STATUS_LABEL } from "./status";

import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { NodeState } from "kzkt/simulation/output";

interface NodePanelProps {
  node: NodeInstance;
  component: ComponentDefinition;
  state: NodeState | undefined;
}

export function NodePanel({ node, component, state }: NodePanelProps) {
  const store = useDesignStore();

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <h2 className="text-base">{node.label ?? component.name}</h2>
        <p className="text-sm text-muted-foreground">{component.category}</p>
      </header>

      {state && (
        <>
          <Separator />
          <section className="flex flex-col gap-1 p-4">
            <Readout
              label={STATUS_LABEL[state.status]}
              value={formatUtilisation(state.utilisation)}
            />
            {/* Capitalised at the call site, not inside `Readout`. That component also renders
              the WHY panel's derivation terms, which are identifiers lifted out of the
              equation beside them — `RpsPerReplica` would stop matching
              `utilisation = offered / (replicas × rpsPerReplica)`. */}
            <Readout
              label={capitaliseLabel("offered")}
              value={`${formatRps(state.offeredRps)} rps`}
            />
            <Readout label={capitaliseLabel("p99")} value={formatLatency(state.latencyMs)} />
            {/* Shed and queue depth live here rather than on the face: the two
              bottom slots hold two numbers and these lost the priority contest.
              Both were computed on every solve and displayed NOWHERE before
              this — a node dropping 40% of its traffic said so on no surface. */}
            <Readout
              label={capitaliseLabel("shed")}
              value={formatErrorRate(shedFractionOf(state))}
            />
            <Readout label={capitaliseLabel("queued")} value={formatRps(state.queueDepth)} />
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
