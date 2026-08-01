"use client";

import { type ByClass, forClass, forClassOr, isByClassWrapped } from "@/engine/solver";

import { useScene, useSceneStore } from "../scene-provider";

import type { Edge, EdgeState, RetryPolicy } from "@/engine/schema";

interface EdgePanelProps {
  edge: Edge;
  state: EdgeState | undefined;
}

/**
 * Writes one class's value into a `byClass` field without disturbing the
 * others. `setFanout` below does not do this — it writes a scalar and
 * collapses whatever wrapper was there, so with two traffic classes editing
 * either one silently overwrites both. Retry and timeout are explicitly
 * per-class fields ("reads are safe to retry and writes usually aren't"),
 * so they go through this instead of copying that wart forward.
 *
 * `value: undefined` clears that one class's entry — timeoutMs is genuinely
 * optional, and "no timeout" has to be reachable from the UI, not just the
 * initial state.
 */
function mergeByClass<T>(
  current: ByClass<T> | undefined,
  classId: string,
  value: T | undefined,
): ByClass<T> | undefined {
  const existing = current !== undefined && isByClassWrapped(current) ? { ...current.byClass } : {};

  if (value === undefined) {
    delete existing[classId];
  } else {
    existing[classId] = value;
  }

  return Object.keys(existing).length > 0 ? { byClass: existing } : undefined;
}

/** Empty means no timeout — the caller waits forever, per invariant 6. */
const parseTimeoutMs = (raw: string): number | undefined => (raw === "" ? undefined : Number(raw));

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
  const workload = useScene((storeState) => storeState.workload);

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

  const setAttempts = (classId: string, attempts: number) => {
    const currentPolicy = forClass<RetryPolicy>(edge.retry, classId);
    const nextRetry = mergeByClass<RetryPolicy>(edge.retry, classId, {
      ...currentPolicy,
      attempts,
    });
    store
      .getState()
      .dispatch(
        { op: "patchEdge", edgeId: edge.id, patch: { retry: nextRetry } },
        "changed retry attempts",
        { coalesceKey: `retry-attempts:${edge.id}:${classId}` },
      );
  };

  const setTimeoutMs = (classId: string, value: number | undefined) => {
    const nextTimeoutMs = mergeByClass<number>(edge.timeoutMs, classId, value);
    store
      .getState()
      .dispatch(
        { op: "patchEdge", edgeId: edge.id, patch: { timeoutMs: nextTimeoutMs } },
        "changed timeout",
        { coalesceKey: `timeout:${edge.id}:${classId}` },
      );
  };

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

        {classes.map((trafficClass) => (
          <label key={trafficClass.id} className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">
              Attempts{classes.length > 1 ? ` · ${trafficClass.label}` : ""}
            </span>
            <input
              type="number"
              className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs"
              min={1}
              step={1}
              value={forClassOr<RetryPolicy>(edge.retry, trafficClass.id, { attempts: 1 }).attempts}
              onChange={(event) => {
                setAttempts(trafficClass.id, Number(event.target.value));
              }}
            />
            <span className="text-[11px] text-muted-foreground/70">
              1 is no retry. Bounds how far a failure can amplify load.
            </span>
          </label>
        ))}

        {classes.map((trafficClass) => (
          <label key={trafficClass.id} className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">
              Timeout (ms){classes.length > 1 ? ` · ${trafficClass.label}` : ""}
            </span>
            <input
              type="number"
              className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs"
              min={0}
              step={1}
              placeholder="none"
              value={forClass<number>(edge.timeoutMs, trafficClass.id) ?? ""}
              onChange={(event) => {
                setTimeoutMs(trafficClass.id, parseTimeoutMs(event.target.value));
              }}
            />
            <span className="text-[11px] text-muted-foreground/70">
              Empty means the caller waits forever. Lowers p99, raises error rate.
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
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted-foreground">amplification</span>
            <span className="font-mono text-xs">{state.amplification.toFixed(2)}×</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-muted-foreground">timeout rate</span>
            <span className="font-mono text-xs">{(state.timeoutRate * 100).toFixed(1)}%</span>
          </div>
        </section>
      )}
    </div>
  );
}
