"use client";

import { formatRps } from "@/engine/format";
import {
  type ByClass,
  forClass,
  forClassOr,
  isByClassWrapped,
  modelLimitsOf,
} from "@/engine/solver";
import { CLIENT_REGISTRY as REGISTRY } from "@/lib/registry";

import { nodeLabel } from "../node-label";
import { useScene, useSceneStore } from "../scene-provider";
import { useSolvedScene } from "../solution-provider";
import { Readout } from "./readout";

import type { Edge, EdgePatch, EdgeState, RetryPolicy, TrafficClass } from "@/engine/schema";

interface EdgePanelProps {
  edge: Edge;
  state: EdgeState | undefined;
}

/**
 * One per-class number on an edge: what to call it, how to read it off the
 * edge, and what to do when it changes.
 *
 * `valueFor` returning `""` renders the placeholder — which is how "no timeout"
 * stays reachable from the UI rather than only from the initial state.
 */
interface ClassFieldSpec {
  label: string;
  min: number;
  hint: string;
  placeholder?: string;
  valueFor: (classId: string) => number | "";
  onValueChange: (classId: string, raw: string) => void;
}

interface ClassFieldProps {
  field: ClassFieldSpec;
  trafficClass: TrafficClass;
  /** Names the class in the label. Pointless, and noisy, with only one. */
  isClassNamed: boolean;
}

/**
 * Writes one class's value into a `byClass` field without disturbing the
 * others. All three per-class numbers go through it; fan-out used to write a
 * scalar instead, which with a second traffic class would have overwritten
 * both on every edit.
 *
 * `value: undefined` clears that one class's entry — timeoutMs is genuinely
 * optional, and "no timeout" has to be reachable from the UI, not just the
 * initial state.
 *
 * KNOWN LIMIT, invisible with one traffic class: a uniform scalar is dropped
 * rather than kept as `default`, so editing class A on an edge with
 * `fanout: 3` leaves class B falling back to 1 instead of 3. Fixing it
 * generically is not one change — preserving the default is right for fan-out
 * and retry, and wrong for timeout, where falling back to a number is the
 * opposite of "no timeout". Decide it when a second class exists to decide
 * against.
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
  // The solved scene, not a fresh subscription: naming the endpoints needs the
  // whole document, and subscribing to it here would re-render the inspector on
  // every command. `SolutionProvider` already holds one, and it is the scene the
  // numbers below came from — see `useSolvedScene`.
  const scene = useSolvedScene();

  /**
   * Every edit on this panel is a `patchEdge` on the same edge, so only the
   * patch, the label and whether it coalesces ever differ.
   *
   * A `coalesceKey` is what makes a drag or a held arrow key one undo instead
   * of forty. `setMode` passes none because flipping a select is already one
   * decision, and folding two of them together would lose the first.
   */
  const patchEdge = (patch: EdgePatch, label: string, coalesceKey?: string) => {
    store
      .getState()
      .dispatch(
        { op: "patchEdge", edgeId: edge.id, patch },
        label,
        coalesceKey === undefined ? {} : { coalesceKey },
      );
  };

  const classes = workload.classes;

  const setMode = (value: string) => {
    patchEdge({ mode: value === "async" ? "async" : "sync" }, "changed edge mode");
  };

  const setFanout = (classId: string, value: number) => {
    // `fanout` is required on `Edge`, and `mergeByClass` only returns
    // `undefined` for an empty result — unreachable here, since `value` is
    // always a number. The fallback keeps the patch well-typed rather than
    // asserting that.
    const nextFanout = mergeByClass<number>(edge.fanout, classId, value) ?? value;
    patchEdge({ fanout: nextFanout }, "changed fan-out", `fanout:${edge.id}:${classId}`);
  };

  const setAttempts = (classId: string, attempts: number) => {
    const current = forClass<RetryPolicy>(edge.retry, classId);
    const retry = mergeByClass<RetryPolicy>(edge.retry, classId, { ...current, attempts });
    patchEdge({ retry }, "changed retry attempts", `retry-attempts:${edge.id}:${classId}`);
  };

  const setTimeoutMs = (classId: string, value: number | undefined) => {
    const timeoutMs = mergeByClass<number>(edge.timeoutMs, classId, value);
    patchEdge({ timeoutMs }, "changed timeout", `timeout:${edge.id}:${classId}`);
  };

  /**
   * Absent `carries` means every class, so the edit is expressed as the set of
   * classes still ticked and collapses back to absent when that is all of them.
   *
   * Writing out the full list instead would be equivalent today and wrong
   * tomorrow: an edge that named every class explicitly would silently stop
   * carrying the next class anyone declares, which is the opposite of what
   * ticking every box says.
   */
  const setCarries = (classId: string, isCarried: boolean) => {
    const current = new Set(edge.carries ?? classes.map((each) => each.id));
    if (isCarried) current.add(classId);
    else current.delete(classId);

    const carried = classes.map((each) => each.id).filter((id) => current.has(id));
    patchEdge(
      { carries: carried.length === classes.length ? undefined : carried },
      "changed which classes this edge carries",
    );
  };

  const modelLimits = modelLimitsOf(edge);

  /**
   * The three per-class numbers, as data.
   *
   * Written out three times they diverged: fan-out wrote a scalar and collapsed
   * whatever wrapper was there, so with a second traffic class editing one
   * would have silently overwritten both. One shape means one place for that to
   * be right.
   */
  const numericFields: ClassFieldSpec[] = [
    {
      label: "Fan-out",
      min: 0,
      hint: "Downstream calls per inbound request. 1 is pass-through.",
      valueFor: (classId) => forClassOr<number>(edge.fanout, classId, 1),
      onValueChange: (classId, raw) => {
        setFanout(classId, Number(raw));
      },
    },
    {
      label: "Attempts",
      min: 1,
      hint: "1 is no retry. Bounds how far a failure can amplify load.",
      valueFor: (classId) => forClassOr<RetryPolicy>(edge.retry, classId, { attempts: 1 }).attempts,
      onValueChange: (classId, raw) => {
        setAttempts(classId, Number(raw));
      },
    },
    {
      label: "Timeout (ms)",
      min: 0,
      placeholder: "none",
      hint: "Empty means the caller waits forever. Lowers p99, raises error rate.",
      valueFor: (classId) => forClass<number>(edge.timeoutMs, classId) ?? "",
      onValueChange: (classId, raw) => {
        setTimeoutMs(classId, parseTimeoutMs(raw));
      },
    },
  ];

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <h2 className="text-sm">{edge.label ?? "Edge"}</h2>
        {/* Named, not id-sliced. "4badaa52 → 9c1e" identifies an edge to nobody. */}
        <p className="text-[11px] text-muted-foreground">
          {nodeLabel(edge.from.node, scene, REGISTRY)} → {nodeLabel(edge.to.node, scene, REGISTRY)}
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

        {/*
          Only worth showing when there is a choice to make. With one class,
          "carries: [x] User traffic" is a checkbox that can only be wrong —
          unticking it stops all traffic through the edge, which the board
          already says more clearly by going idle.
        */}
        {classes.length > 1 && (
          <fieldset className="flex flex-col gap-1">
            <legend className="text-xs text-muted-foreground">Carries</legend>
            {classes.map((trafficClass) => (
              <label key={trafficClass.id} className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={edge.carries === undefined || edge.carries.includes(trafficClass.id)}
                  onChange={(event) => {
                    setCarries(trafficClass.id, event.target.checked);
                  }}
                />
                <span className="text-foreground">{trafficClass.label}</span>
              </label>
            ))}
            <span className="text-[11px] text-muted-foreground/70">
              Untick to route a class around this edge — writes past a cache, say.
            </span>
          </fieldset>
        )}

        {numericFields.map((field) =>
          classes.map((trafficClass) => (
            <ClassField
              key={`${field.label}:${trafficClass.id}`}
              field={field}
              trafficClass={trafficClass}
              isClassNamed={classes.length > 1}
            />
          )),
        )}
      </section>

      {state && (
        <section className="flex flex-col gap-1 border-t border-border p-4">
          <Readout label="carries" value={`${formatRps(state.baseRps)} rps`} />
          <Readout label="attempted" value={`${formatRps(state.attemptedRps)} rps`} />
          <Readout label="amplification" value={`${state.amplification.toFixed(2)}×`} />
          <Readout label="timeout rate" value={`${(state.timeoutRate * 100).toFixed(1)}%`} />
        </section>
      )}

      {/*
        What the model does not cover about THIS edge. Stated where it applies
        rather than ranked in the findings list, where it would sit forever and
        count toward a total that is supposed to mean "things wrong with your
        design".
      */}
      {modelLimits.length > 0 && (
        <section className="flex flex-col gap-2 border-t border-border p-4">
          <h3 className="text-xs tracking-wide text-muted-foreground uppercase">Not modelled</h3>
          {modelLimits.map((limit) => (
            <p key={limit.id} className="text-[11px] leading-relaxed text-muted-foreground/70">
              {limit.caption}
            </p>
          ))}
        </section>
      )}
    </div>
  );
}

function ClassField({ field, trafficClass, isClassNamed }: ClassFieldProps) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">
        {field.label}
        {isClassNamed ? ` · ${trafficClass.label}` : ""}
      </span>
      <input
        type="number"
        className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs"
        min={field.min}
        step={1}
        placeholder={field.placeholder ?? ""}
        value={field.valueFor(trafficClass.id)}
        onChange={(event) => {
          field.onValueChange(trafficClass.id, event.target.value);
        }}
      />
      <span className="text-[11px] text-muted-foreground/70">{field.hint}</span>
    </label>
  );
}
