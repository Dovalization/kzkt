"use client";

import { useSceneStore } from "../scene-provider";
import { BlastRadius } from "./blast-radius";
import { DerivationPanel } from "./derivation-panel";
import { ParamField } from "./param-field";

import type { ComponentDef, NodeInstance, NodeState } from "@/engine/schema";

interface NodePanelProps {
  node: NodeInstance;
  component: ComponentDef;
  state: NodeState | undefined;
}

const STATUS_LABEL: Record<NodeState["status"], string> = {
  idle: "Idle",
  healthy: "Healthy",
  queueing: "Queueing",
  saturated: "Saturated",
  shedding: "Shedding",
  down: "Down",
};

export function NodePanel({ node, component, state }: NodePanelProps) {
  const store = useSceneStore();

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <h2 className="text-sm">{node.label ?? component.name}</h2>
        <p className="text-xs text-muted-foreground">{component.category}</p>
      </header>

      {state && (
        <section className="flex flex-col gap-1 border-t border-border p-4">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted-foreground">{STATUS_LABEL[state.status]}</span>
            <span className="font-mono text-xs">{Math.round(state.utilisation * 100)}%</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted-foreground">offered</span>
            <span className="font-mono text-xs">{Math.round(state.offeredRps)} rps</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted-foreground">p99</span>
            <span className="font-mono text-xs">{Math.round(state.latencyMs)} ms</span>
          </div>
        </section>
      )}

      {component.params.length > 0 && (
        <section className="flex flex-col gap-3 border-t border-border p-4">
          {component.params.map((spec) => (
            <ParamField
              key={spec.key}
              spec={spec}
              // Absent means the registry default is in force. Passing the
              // resolved value instead would make every field look "set", and
              // the next write would densify a scene that is meant to stay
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
      )}

      {state?.trace && <DerivationPanel derivation={state.trace} />}

      <BlastRadius node={node} hasCapacity={(component.capacity.rpsPerReplica ?? 0) > 0} />

      {component.doesNot && component.doesNot.length > 0 && (
        <section className="flex flex-col gap-1 border-t border-border p-4">
          <h3 className="text-xs tracking-wide text-muted-foreground uppercase">Does not</h3>
          {component.doesNot.map((claim) => (
            <p key={claim} className="text-[11px] leading-relaxed text-muted-foreground">
              {claim}
            </p>
          ))}
        </section>
      )}
    </div>
  );
}
