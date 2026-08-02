"use client";

import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";

import { nodeLabel } from "../node-label";
import { useScene, useSceneStore } from "../scene-provider";

import type { TrafficClass, WorkloadSpec } from "@/engine/schema";

/**
 * Where a traffic class comes from.
 *
 * The workload was authorable by nobody until now: `createDefaultWorkload`
 * declared one class called "User traffic" and nothing could add a second, so
 * `Edge.carries`, every `ByClass` field and the whole per-class vector were
 * exercised by exactly one value.
 *
 * It edits through `setWorkload` rather than a `Command`, and that is a
 * decision rather than an omission. The workload is not part of the Scene
 * (invariant 4) — it is a pinned input to `solve()` — so it is not undoable,
 * for the same reason the traffic slider is not. What it IS is persisted, which
 * is the guarantee that actually matters here and the one that was missing.
 *
 * `id` is deliberately not editable. It is what `carries` and every `byClass`
 * key point at, so renaming one would silently unhook an edge's restriction and
 * a per-class timeout from the class they were written for. Minted once on add
 * and never shown; `label` is what appears everywhere a human reads.
 */

interface ClassRowProps {
  trafficClass: TrafficClass;
  index: number;
  sourceOptions: readonly { id: string; label: string }[];
  onChange: (index: number, next: TrafficClass) => void;
  onRemove: (index: number) => void;
}

const FIELD = "w-full rounded border border-border bg-background px-2 py-1 text-xs";
const NUMBER_FIELD = `${FIELD} font-mono`;

/**
 * One past the highest `class-N` already declared.
 *
 * Ids are minted here and never typed, so this only has to avoid colliding with
 * its own past output. A workload carrying hand-authored ids — a fixture's
 * `read` and `write` — contributes no number and is stepped over rather than
 * renamed, because renaming one is exactly what would unhook a `carries`.
 */
const mintClassId = (existing: readonly TrafficClass[]): string => {
  const numbered = existing
    .map((each) => Number(/^class-(\d+)$/.exec(each.id)?.[1]))
    .filter((value) => Number.isFinite(value));

  return `class-${(Math.max(0, ...numbered) + 1).toString()}`;
};

export function WorkloadPanel() {
  const store = useSceneStore();
  const workload = useScene((state) => state.workload);
  // `scene.nodes` and not `scene`: the node list is a stable reference across a
  // drag, so this panel re-renders when someone adds or renames a node rather
  // than on every frame of a move.
  const nodes = useScene((state) => state.scene.nodes);

  const sourceOptions = nodes.map((node) => ({
    id: node.id,
    label: nodeLabel(node.id, { nodes }, REGISTRY),
  }));

  const commit = (next: WorkloadSpec) => {
    store.getState().setWorkload(next);
  };

  const setClassAt = (index: number, next: TrafficClass) => {
    commit({
      ...workload,
      classes: workload.classes.map((each, at) => (at === index ? next : each)),
    });
  };

  const removeClassAt = (index: number) => {
    commit({ ...workload, classes: workload.classes.filter((_, at) => at !== index) });
  };

  const addClass = () => {
    // Entering at the first node rather than at nothing. A class whose source
    // names no node injects no traffic at all, which reads as a broken solver
    // rather than an unfinished edit — and there is no "finish configuring
    // this" step anywhere else in this tool either.
    const source = nodes[0]?.id;
    if (!source) return;

    commit({
      ...workload,
      classes: [
        ...workload.classes,
        {
          id: mintClassId(workload.classes),
          label: "New class",
          source,
          rate: { share: 0.5 },
        },
      ],
    });
  };

  return (
    <section className="flex flex-col gap-3 border-t border-border p-4">
      <h3 className="text-xs tracking-wide text-muted-foreground uppercase">Traffic</h3>

      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">Headline rps</span>
        <input
          type="number"
          className={NUMBER_FIELD}
          min={0}
          step={100}
          value={typeof workload.rps === "number" ? workload.rps : 0}
          onChange={(event) => {
            commit({ ...workload, rps: Number(event.target.value) });
          }}
        />
        <span className="text-[11px] text-muted-foreground/70">
          What the slider multiplies. Share-based classes scale with it; fixed ones do not.
        </span>
      </label>

      {workload.classes.map((trafficClass, index) => (
        <ClassRow
          key={trafficClass.id}
          trafficClass={trafficClass}
          index={index}
          sourceOptions={sourceOptions}
          onChange={setClassAt}
          onRemove={removeClassAt}
        />
      ))}

      {workload.classes.length === 0 && (
        <p className="text-[11px] leading-relaxed text-muted-foreground/70">
          No classes, so nothing enters the graph and every node reads idle. Add one to put traffic
          back on the board.
        </p>
      )}

      <button
        type="button"
        onClick={addClass}
        className="self-start rounded border border-border px-2 py-1 text-xs text-foreground hover:bg-accent/40"
      >
        Add a class
      </button>
    </section>
  );
}

function ClassRow({ trafficClass, index, sourceOptions, onChange, onRemove }: ClassRowProps) {
  const isShare = "share" in trafficClass.rate;

  // Carrying the number across would read 0.2 as 0.2 rps. A share and a rate
  // are different quantities, so switching restates rather than converts.
  const setRateKind = (value: string) => {
    onChange(index, {
      ...trafficClass,
      rate: value === "share" ? { share: 0.5 } : { rps: 500 },
    });
  };

  const setRateAmount = (raw: string) => {
    const amount = Number(raw);
    onChange(index, { ...trafficClass, rate: isShare ? { share: amount / 100 } : { rps: amount } });
  };

  const setKind = (value: string) => {
    onChange(index, { ...trafficClass, kind: value === "write" ? "write" : "read" });
  };

  const rateAmount = (): number => {
    if ("share" in trafficClass.rate) return Math.round(trafficClass.rate.share * 100);
    return typeof trafficClass.rate.rps === "number" ? trafficClass.rate.rps : 0;
  };

  return (
    <div className="flex flex-col gap-2 rounded border border-border/60 p-2">
      <div className="flex items-center gap-2">
        <input
          type="text"
          aria-label="Class name"
          className={FIELD}
          value={trafficClass.label}
          onChange={(event) => {
            onChange(index, { ...trafficClass, label: event.target.value });
          }}
        />
        <button
          type="button"
          aria-label={`Remove ${trafficClass.label}`}
          onClick={() => {
            onRemove(index);
          }}
          className="shrink-0 rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-accent/40"
        >
          ×
        </button>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-muted-foreground">Enters at</span>
        <select
          className={FIELD}
          value={trafficClass.source}
          onChange={(event) => {
            onChange(index, { ...trafficClass, source: event.target.value });
          }}
        >
          {sourceOptions.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <div className="flex gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-[11px] text-muted-foreground">Rate</span>
          <select
            className={FIELD}
            value={isShare ? "share" : "fixed"}
            onChange={(event) => {
              setRateKind(event.target.value);
            }}
          >
            <option value="share">Share of rps</option>
            <option value="fixed">Fixed rate</option>
          </select>
        </label>

        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-[11px] text-muted-foreground">{isShare ? "Percent" : "Rps"}</span>
          <input
            type="number"
            className={NUMBER_FIELD}
            min={0}
            step={isShare ? 5 : 100}
            value={rateAmount()}
            onChange={(event) => {
              setRateAmount(event.target.value);
            }}
          />
        </label>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-[11px] text-muted-foreground">Kind</span>
        <select
          className={FIELD}
          value={trafficClass.kind ?? "read"}
          onChange={(event) => {
            setKind(event.target.value);
          }}
        >
          <option value="read">Read — a cache can absorb it</option>
          <option value="write">Write — every one reaches the store</option>
        </select>
      </label>
    </div>
  );
}
