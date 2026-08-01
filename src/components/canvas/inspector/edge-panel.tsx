"use client";

import { useStore } from "zustand";

import { forClassOr } from "@/engine/solver";

import { useSceneStore } from "../scene-provider";

import type { Edge, EdgeState } from "@/engine/schema";

interface EdgePanelProps {
  edge: Edge;
  state: EdgeState | undefined;
}

/**
 * Edges are first-class here.
 *
 * Fan-out is the field that moves the numbers most, and the one people reach
 * for: "how many queries does one request actually make" is the question that
 * turns a diagram into a capacity argument. Timeouts, retries and breakers live
 * on the same object and land here as they get modelled.
 */
export function EdgePanel({ edge, state }: EdgePanelProps) {
  const store = useSceneStore();

  const setMode = (value: string) => {
    store.getState().dispatch(
      {
        op: "patchEdge",
        edgeId: edge.id,
        patch: { mode: value === "async" ? "async" : "sync" },
      },
      "changed edge mode",
    );
  };

  const setFanout = (value: number) => {
    store
      .getState()
      .dispatch({ op: "patchEdge", edgeId: edge.id, patch: { fanout: value } }, "changed fan-out", {
        coalesceKey: `fanout:${edge.id}`,
      });
  };
  const workload = useStore(store, (state_) => state_.workload);

  // One class today, and the editor already reads per class rather than
  // assuming a scalar — so a read/write split costs a row here, not a rewrite.
  const classes = workload.classes;

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <h2 className="text-sm">{edge.label ?? "Edge"}</h2>
        <p className="font-mono text-[11px] text-muted-foreground">
          {edge.from.node.slice(0, 8)} → {edge.to.node.slice(0, 8)}
        </p>
      </header>

      <section className="flex flex-col gap-3 border-t border-border p-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Mode</span>
          <select
            className="w-full rounded border border-border bg-background px-2 py-1 text-xs"
            value={edge.mode}
            onChange={(event) => {
              setMode(event.target.value);
            }}
          >
            <option value="sync">Synchronous — the caller waits</option>
            <option value="async">Asynchronous — outside the caller&rsquo;s budget</option>
          </select>
        </label>

        {classes.map((trafficClass) => (
          <label key={trafficClass.id} className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">
              Fan-out{classes.length > 1 ? ` · ${trafficClass.label}` : ""}
            </span>
            <input
              type="number"
              className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs"
              min={0}
              step={1}
              value={forClassOr<number>(edge.fanout, trafficClass.id, 1)}
              onChange={(event) => {
                setFanout(Number(event.target.value));
              }}
            />
            <span className="text-[11px] text-muted-foreground/70">
              Downstream calls per inbound request. 1 is pass-through.
            </span>
          </label>
        ))}
      </section>

      {state && (
        <section className="flex flex-col gap-1 border-t border-border p-4">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted-foreground">carries</span>
            <span className="font-mono text-xs">{Math.round(state.baseRps)} rps</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted-foreground">attempted</span>
            <span className="font-mono text-xs">{Math.round(state.attemptedRps)} rps</span>
          </div>
        </section>
      )}
    </div>
  );
}
