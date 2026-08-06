"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { CLIENT_REGISTRY as REGISTRY } from "@/registry/loader";
import { formatRps } from "@/shared/lib/format";
import { forClass, forClassOr, mergeByClass, modelLimitsFrom } from "@/simulation/solver";

import { useDesign, useDesignStore } from "../design-provider";
import { nodeLabel } from "../node-label";
import { useSolvedDesign } from "../solution-provider";
import { FieldSelect } from "./field-select";
import { Readout } from "./readout";

import type { Edge, EdgePatch, RetryPolicy } from "@/design/design";
import type { EdgeState } from "@/simulation/output";
import type { TrafficClass } from "@/simulation/workload";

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

const MODE_OPTIONS = [
  { value: "sync", label: "Synchronous — the caller waits" },
  { value: "async", label: "Asynchronous — outside the caller\u2019s budget" },
] as const;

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
  const store = useDesignStore();
  const workload = useDesign((storeState) => storeState.workload);
  // The solved design, not a fresh subscription: naming the endpoints needs the
  // whole document, and subscribing to it here would re-render the inspector on
  // every command. `SolutionProvider` already holds one, and it is the design the
  // numbers below came from — see `useSolvedDesign`.
  const design = useSolvedDesign();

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
  const classIds = classes.map((each) => each.id);

  const setMode = (value: string) => {
    patchEdge({ mode: value === "async" ? "async" : "sync" }, "changed edge mode");
  };

  /**
   * `share` is a FRACTION on the document and a percentage in the field.
   *
   * The workload panel already made that choice for a class's own share, so an
   * edge asking for `0.5` beside a panel asking for `50` would be one concept
   * with two spellings. Rounded to two places rather than to whole percents,
   * which is where that panel loses a three-way split: `1/3` survives here as
   * `33.33` and comes back as `0.3333`.
   */
  const setShare = (classId: string, percent: number) => {
    const share = mergeByClass<number>(edge.share, classId, percent / 100, classIds);
    patchEdge({ share }, "changed share", `share:${edge.id}:${classId}`);
  };

  const setFanout = (classId: string, value: number) => {
    // `fanout` is required on `Edge`, and `mergeByClass` only returns
    // `undefined` for an empty result — unreachable here, since `value` is
    // always a number. The fallback keeps the patch well-typed rather than
    // asserting that.
    const nextFanout = mergeByClass<number>(edge.fanout, classId, value, classIds) ?? value;
    patchEdge({ fanout: nextFanout }, "changed fan-out", `fanout:${edge.id}:${classId}`);
  };

  const setAttempts = (classId: string, attempts: number) => {
    const current = forClass<RetryPolicy>(edge.retry, classId);
    const retry = mergeByClass<RetryPolicy>(
      edge.retry,
      classId,
      { ...current, attempts },
      classIds,
    );
    patchEdge({ retry }, "changed retry attempts", `retry-attempts:${edge.id}:${classId}`);
  };

  const setTimeoutMs = (classId: string, value: number | undefined) => {
    const timeoutMs = mergeByClass<number>(edge.timeoutMs, classId, value, classIds);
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

  const modelLimits = modelLimitsFrom(edge);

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
      /*
       * Read by the solver since Phase 1 and reachable from nothing until now.
       *
       * Absent means 1, and that is worth stating because the obvious guess is
       * wrong: an undeclared branch does not split its caller's traffic, it
       * sends the FULL rate down every path. `edgeContribution` multiplies
       * `served × forwarded × fanout × share`, so two children of one node each
       * saw 100% and there was no way to say otherwise.
       *
       * Nothing checks that a node's outbound shares sum to 100%, and nothing
       * should: invariant 6 says incompleteness lowers confidence, never
       * availability. A branch summing to 140% is a claim worth a RULE, not a
       * field that refuses to take the number.
       */
      label: "Share (%)",
      min: 0,
      hint: "Fraction of the caller's traffic taking this path. 100 is all of it.",
      valueFor: (classId) => Math.round(forClassOr<number>(edge.share, classId, 1) * 10000) / 100,
      onValueChange: (classId, raw) => {
        setShare(classId, Number(raw));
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
        <h2 className="text-base">{edge.label ?? "Edge"}</h2>
        {/* Named, not id-sliced. "4badaa52 → 9c1e" identifies an edge to nobody. */}
        <p className="text-sm text-muted-foreground">
          {nodeLabel(edge.from.node, design, REGISTRY)} →{" "}
          {nodeLabel(edge.to.node, design, REGISTRY)}
        </p>
      </header>

      <Separator />
      <section className="flex flex-col gap-3 p-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">Mode</span>
          <FieldSelect
            value={edge.mode}
            options={MODE_OPTIONS}
            onValueChange={setMode}
            ariaLabel="Mode"
          />
        </label>

        {/*
          Only worth showing when there is a choice to make. With one class,
          "carries: [x] User traffic" is a checkbox that can only be wrong —
          unticking it stops all traffic through the edge, which the board
          already says more clearly by going idle.
        */}
        {classes.length > 1 && (
          <fieldset className="flex flex-col gap-1">
            <legend className="text-sm text-muted-foreground">Carries</legend>
            {classes.map((trafficClass) => (
              <label key={trafficClass.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={edge.carries === undefined || edge.carries.includes(trafficClass.id)}
                  onCheckedChange={(checked) => {
                    setCarries(trafficClass.id, checked);
                  }}
                />
                <span className="text-foreground">{trafficClass.label}</span>
              </label>
            ))}
            <span className="text-sm text-muted-foreground/70">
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
        <>
          <Separator />
          <section className="flex flex-col gap-1 p-4">
            <Readout label="carries" value={`${formatRps(state.baseRps)} rps`} />
            <Readout label="attempted" value={`${formatRps(state.attemptedRps)} rps`} />
            <Readout label="amplification" value={`${state.amplification.toFixed(2)}×`} />
            <Readout label="timeout rate" value={`${(state.timeoutRate * 100).toFixed(1)}%`} />
            {/*
            What the CALLER waits here, which is not what the target takes: an
            edge widens its target's tail for fan-out, truncates it at the
            timeout, and multiplies by the attempts its failure rate provokes.
            Both tracks, because behind a cache they can name different children.

            Deliberately NOT a percentage of the caller's budget. `downstreamMs`
            is a max over siblings rather than a sum, so no such share exists
            and printing one would invent it. `EdgeState` says so at length.
          */}
            {state.callerWaitMs && (
              <>
                <Readout
                  label="caller waits"
                  value={`${state.callerWaitMs.p99.toFixed(1)}ms p99`}
                />
                <Readout
                  label="caller waits"
                  value={`${state.callerWaitMs.p50.toFixed(1)}ms p50`}
                />
              </>
            )}
          </section>
        </>
      )}

      {/*
        The critical path, stated in words rather than as a number, because it
        is a claim about which SIBLING the caller is actually blocked on — and a
        boolean printed as `true` beside four figures reads as a fifth figure.
      */}
      {state?.setsCallerWait?.p99 === true && (
        <>
          <Separator />
          <section className="p-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              This is the call {nodeLabel(edge.from.node, design, REGISTRY)} is waiting on. Of
              everything it calls synchronously, this one sets its p99.
            </p>
          </section>
        </>
      )}

      {/*
        What the model does not cover about THIS edge. Stated where it applies
        rather than ranked in the findings list, where it would sit forever and
        count toward a total that is supposed to mean "things wrong with your
        design".
      */}
      {modelLimits.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-2 p-4">
            <h3 className="text-sm tracking-wide text-muted-foreground uppercase">Not modelled</h3>
            {modelLimits.map((limit) => (
              <p key={limit.id} className="text-sm leading-relaxed text-muted-foreground/70">
                {limit.caption}
              </p>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

function ClassField({ field, trafficClass, isClassNamed }: ClassFieldProps) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">
        {field.label}
        {isClassNamed ? ` · ${trafficClass.label}` : ""}
      </span>
      <Input
        type="number"
        className="font-mono"
        min={field.min}
        step={1}
        placeholder={field.placeholder ?? ""}
        value={field.valueFor(trafficClass.id)}
        onChange={(event) => {
          field.onValueChange(trafficClass.id, event.target.value);
        }}
      />
      <span className="text-sm text-muted-foreground/70">{field.hint}</span>
    </label>
  );
}
