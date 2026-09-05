"use client";

import { forSegment, forSegmentOr, mergeBySegment, toModelLimits } from "kzkt/simulation/solver";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { formatRps } from "@/shared/lib/format";

import { useDesign, useDesignStore } from "../design-provider";
import { edgeLabel, nodeLabel } from "../node-label";
import { components } from "../registry";
import { useSolvedDesign } from "../solution-provider";
import { useTextBuffer } from "../use-text-buffer";
import { FieldSelect } from "./field-select";
import { Reading } from "./reading";

import type { Edge, EdgePatch, EdgeRoute, EdgeSide, RetryPolicy } from "kzkt/design/design";
import type { EdgeState } from "kzkt/simulation/output";
import type { TrafficSegment } from "kzkt/simulation/workload";

/** The absence of a pin, spelled so a select can carry it. Not a fifth side. */
const AUTOMATIC = "automatic";

/**
 * Which face of each card this edge leaves and arrives on.
 *
 * `EdgeRoute.from.side` and `to.side` have been in the schema and honoured by
 * the router since Phase 45 — _"a pin wins outright, and it is now the ONLY
 * thing that can put an edge on a side its neighbour does not face"_ — and the
 * only way to set one was to pull an edge off a port while creating it. Which
 * meant a side could be chosen once, at the moment of least information, and
 * never again.
 *
 * `Automatic` is the absence of a pin rather than a fifth side, so it clears the
 * key rather than writing a value: invariant 5 binds `routes` the way it binds
 * `layout`, and an edge nobody has aimed should carry nothing.
 *
 * A side per END, because they are independent questions — an edge can be
 * aimed out of one card without any opinion about how it meets the other.
 */
const SIDE_OPTIONS = [
  { value: AUTOMATIC, label: "Automatic" },
  { value: "top", label: "Top" },
  { value: "right", label: "Right" },
  { value: "bottom", label: "Bottom" },
  { value: "left", label: "Left" },
];

interface EdgePanelProps {
  edge: Edge;
  state: EdgeState | undefined;
}

/**
 * One per-segment number on an edge: what to call it, how to read it off the
 * edge, and what to do when it changes.
 *
 * `read` returning `""` renders the placeholder — which is how "no timeout"
 * stays reachable from the UI rather than only from the initial state.
 */
interface SegmentField {
  label: string;
  min: number;
  /** Whole numbers everywhere except a field whose own domain is fractional
   *  — `Share (%)`, kept to two decimal places below. Chrome's native
   *  `<input type="number">` rejects a typed "." outright when `step` is a
   *  whole number, so this is a real input constraint, not a display nicety. */
  step?: number;
  hint: string;
  placeholder?: string;
  read: (segmentId: string) => number | "";
  onValueChange: (segmentId: string, raw: string) => void;
}

interface SegmentFieldProps {
  field: SegmentField;
  trafficSegment: TrafficSegment;
  /** Names the segment in the label. Pointless, and noisy, with only one. */
  isSegmentNamed: boolean;
}

const MODE_OPTIONS = [
  { value: "sync", label: "Synchronous — the caller waits" },
  { value: "async", label: "Asynchronous — outside the caller’s budget" },
] as const;

/** Empty means no timeout — the caller waits forever, per invariant 6. */
const parseTimeoutMs = (raw: string): number | undefined => (raw === "" ? undefined : Number(raw));

/**
 * Which segment this edge is critical FOR, when that is not all of them.
 *
 * The sentence above it is true of the edge and vague about the traffic:
 * `setsCallerWait` on the headline is the worst segment's answer, so an edge
 * that sets the wait for writes and not for reads has always said "this is the
 * call it is waiting on" without saying which call. Per-segment flags make the
 * qualifier available, and it is added only when it narrows something —
 * naming every segment would be the same sentence with a list stapled on.
 */
const criticalSegmentLabel = (
  state: EdgeState,
  segments: readonly TrafficSegment[],
): string | undefined => {
  const critical = segments.filter(
    (each) => state.bySegment?.[each.id]?.setsCallerWait?.p99 === true,
  );
  if (critical.length === 0 || critical.length === segments.length) return undefined;

  return ` for ${critical.map((each) => each.label).join(" and ")}`;
};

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

  const segments = workload.segments;
  const segmentIds = segments.map((each) => each.id);

  const setMode = (value: string) => {
    patchEdge({ mode: value === "async" ? "async" : "sync" }, "changed edge mode");
  };

  /**
   * `share` is a FRACTION on the document and a percentage in the field.
   *
   * The workload panel already made that choice for a segment's own share, so
   * an edge asking for `0.5` beside a panel asking for `50` would be one
   * concept with two spellings. Rounded to two places rather than to whole
   * percents, which is where that panel loses a three-way split: `1/3`
   * survives here as `33.33` and comes back as `0.3333`.
   */
  const setShare = (segmentId: string, percentOfCallerTraffic: number) => {
    const share = mergeBySegment<number>(
      edge.share,
      segmentId,
      percentOfCallerTraffic / 100,
      segmentIds,
    );
    patchEdge({ share }, "changed share", `share:${edge.id}:${segmentId}`);
  };

  const setFanout = (segmentId: string, value: number) => {
    // `fanout` is required on `Edge`, and `mergeBySegment` only returns
    // `undefined` for an empty result — unreachable here, since `value` is
    // always a number. The fallback keeps the patch well-typed rather than
    // asserting that.
    const nextFanout = mergeBySegment<number>(edge.fanout, segmentId, value, segmentIds) ?? value;
    patchEdge({ fanout: nextFanout }, "changed fan-out", `fanout:${edge.id}:${segmentId}`);
  };

  const setAttempts = (segmentId: string, attempts: number) => {
    const current = forSegment<RetryPolicy>(edge.retry, segmentId);
    const retry = mergeBySegment<RetryPolicy>(
      edge.retry,
      segmentId,
      { ...current, attempts },
      segmentIds,
    );
    patchEdge({ retry }, "changed retry attempts", `retry-attempts:${edge.id}:${segmentId}`);
  };

  /**
   * A share of base load, entered as a percentage and stored as the fraction
   * `RetryPolicy.budget` is declared in — the same conversion `setShare` makes,
   * in the same place, for the same reason: nobody writes 0.15 when they mean
   * fifteen percent, and a unit that converts at the call site converts twice
   * the day a second caller appears.
   */
  const setRetryBudget = (segmentId: string, percentOfBaseLoad: number | undefined) => {
    const current = forSegment<RetryPolicy>(edge.retry, segmentId);
    const attempts = current?.attempts ?? 1;
    const policy: RetryPolicy =
      percentOfBaseLoad === undefined
        ? { ...current, attempts }
        : { ...current, attempts, budget: percentOfBaseLoad / 100 };

    // Removed rather than set to `undefined`: absence and `0` mean opposite
    // things here — no budget leaves the attempt count as the only bound, and a
    // budget of zero is a policy that never retries.
    if (percentOfBaseLoad === undefined) delete policy.budget;

    const retry = mergeBySegment<RetryPolicy>(edge.retry, segmentId, policy, segmentIds);
    patchEdge({ retry }, "changed retry budget", `retry-budget:${edge.id}:${segmentId}`);
  };

  const setTimeoutMs = (segmentId: string, value: number | undefined) => {
    const timeoutMs = mergeBySegment<number>(edge.timeoutMs, segmentId, value, segmentIds);
    patchEdge({ timeoutMs }, "changed timeout", `timeout:${edge.id}:${segmentId}`);
  };

  /**
   * Absent `carries` means every segment, so the edit is expressed as the set
   * of segments still ticked and collapses back to absent when that is all
   * of them.
   *
   * Writing out the full list instead would be equivalent today and wrong
   * tomorrow: an edge that named every segment explicitly would silently
   * stop carrying the next segment anyone declares, which is the opposite of
   * what ticking every box says.
   */
  const setCarries = (segmentId: string, isCarried: boolean) => {
    const current = new Set(edge.carries ?? segments.map((each) => each.id));
    if (isCarried) current.add(segmentId);
    else current.delete(segmentId);

    const carried = segments.map((each) => each.id).filter((id) => current.has(id));
    patchEdge(
      { carries: carried.length === segments.length ? undefined : carried },
      "changed which segments this edge carries",
    );
  };

  const modelLimits = toModelLimits(edge);

  /**
   * The three per-segment numbers, as data.
   *
   * Written out three times they diverged: fan-out wrote a scalar and
   * collapsed whatever wrapper was there, so with a second traffic segment
   * editing one would have silently overwritten both. One shape means one
   * place for that to be right.
   */
  const numericFields: SegmentField[] = [
    {
      label: "Fan-out",
      min: 0,
      hint: "Downstream calls per inbound request. 1 is pass-through.",
      read: (segmentId) => forSegmentOr<number>(edge.fanout, segmentId, 1),
      onValueChange: (segmentId, raw) => {
        setFanout(segmentId, Number(raw));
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
      step: 0.01,
      hint: "Fraction of the caller's traffic taking this path. 100 is all of it.",
      read: (segmentId) => Math.round(forSegmentOr<number>(edge.share, segmentId, 1) * 10000) / 100,
      onValueChange: (segmentId, raw) => {
        setShare(segmentId, Number(raw));
      },
    },
    {
      label: "Attempts",
      min: 1,
      hint: "1 is no retry. Bounds how far a failure can amplify load.",
      read: (segmentId) =>
        forSegmentOr<RetryPolicy>(edge.retry, segmentId, { attempts: 1 }).attempts,
      onValueChange: (segmentId, raw) => {
        setAttempts(segmentId, Number(raw));
      },
    },
    {
      // The industry term, because `solve.retry-storm`'s explain tells the
      // reader "the thing that actually bounds it is a retry budget" — and a
      // control named anything else leaves that advice pointing at nothing
      // somebody can find. Whether every reader already knows the term is not
      // the question; the tool teaches it in the finding, and then has to be
      // consistent with itself.
      //
      // "(% of base)" rather than a bare "(%)", because THAT part genuinely is
      // ambiguous — requests retried, attempts spent and traffic added are
      // three different denominators. `Share (%)` above gets away with a bare
      // percent only because a share of the caller's traffic is the one thing
      // it could mean.
      label: "Retry budget (% of base)",
      min: 0,
      step: 1,
      placeholder: "none",
      hint: "The most extra load retries may add. 10 means this edge never carries more than 1.1× what it would with none.",
      read: (segmentId) => {
        const budget = forSegment<RetryPolicy>(edge.retry, segmentId)?.budget;
        return budget === undefined ? "" : Math.round(budget * 10000) / 100;
      },
      onValueChange: (segmentId, raw) => {
        setRetryBudget(segmentId, raw === "" ? undefined : Number(raw));
      },
    },
    {
      label: "Timeout (ms)",
      min: 0,
      placeholder: "none",
      hint: "Empty means the caller waits forever. Lowers p99, raises error rate.",
      read: (segmentId) => forSegment<number>(edge.timeoutMs, segmentId) ?? "",
      onValueChange: (segmentId, raw) => {
        setTimeoutMs(segmentId, parseTimeoutMs(raw));
      },
    },
  ];

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <h2 className="text-base">{edge.label ?? "Edge"}</h2>
        {/* Named, not id-sliced. "4badaa52 → 9c1e" identifies an edge to nobody. */}
        <p className="text-sm text-muted-foreground">{edgeLabel(edge.id, design, components)}</p>
      </header>

      <Separator />
      <section className="flex flex-col gap-3 p-4">
        <EdgeNameField edge={edge} />
        <label className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">Mode</span>
          <FieldSelect
            value={edge.mode}
            options={MODE_OPTIONS}
            onValueChange={setMode}
            ariaLabel="Mode"
          />
        </label>

        <EdgeNetworkField edge={edge} />

        <EdgeSideFields edge={edge} />
        <EdgeBendsField edge={edge} />

        {/*
          Only worth showing when there is a choice to make. With one segment,
          "carries: [x] User traffic" is a checkbox that can only be wrong —
          unticking it stops all traffic through the edge, which the board
          already says more clearly by going idle.
        */}
        {segments.length > 1 && (
          <fieldset className="flex flex-col gap-1">
            <legend className="text-sm text-muted-foreground">Carries</legend>
            {segments.map((trafficSegment) => (
              <label key={trafficSegment.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={edge.carries === undefined || edge.carries.includes(trafficSegment.id)}
                  onCheckedChange={(checked) => {
                    setCarries(trafficSegment.id, checked);
                  }}
                />
                <span className="text-foreground">{trafficSegment.label}</span>
              </label>
            ))}
            <span className="text-sm text-muted-foreground-subtle">
              Untick to route a segment around this edge — writes past a cache, say.
            </span>
          </fieldset>
        )}

        {numericFields.map((field) =>
          segments.map((trafficSegment) => (
            <SegmentField
              key={`${field.label}:${trafficSegment.id}`}
              field={field}
              trafficSegment={trafficSegment}
              isSegmentNamed={segments.length > 1}
            />
          )),
        )}
      </section>

      {state && (
        <>
          <Separator />
          <section className="flex flex-col gap-1 p-4">
            <Reading label="carries" value={`${formatRps(state.baseRps)} rps`} />
            <Reading label="attempted" value={`${formatRps(state.attemptedRps)} rps`} />
            <Reading label="amplification" value={`${state.amplification.toFixed(2)}×`} />
            <Reading label="timeout rate" value={`${(state.timeoutRate * 100).toFixed(1)}%`} />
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
                <Reading
                  label="caller waits"
                  value={`${state.callerWaitMs.p99.toFixed(1)}ms p99`}
                />
                <Reading
                  label="caller waits"
                  value={`${state.callerWaitMs.p50.toFixed(1)}ms p50`}
                />
              </>
            )}
          </section>
        </>
      )}

      {/*
        The same readings, per segment — where the headline above is a collapse.

        This is what the vector is FOR. Behind a cache, reads are absorbed and
        writes go through untouched, so one edge can be quiet for one segment
        and timing out on another, and the blended figure above describes
        neither. The solver has always computed these and thrown them away at
        the collapse; there was nowhere to put them until here.

        Only past one segment, because with one the headline IS the segment and
        a second copy of it would read as a second measurement.
      */}
      {state?.bySegment && segments.length > 1 && (
        <>
          <Separator />
          <section className="flex flex-col gap-3 p-4">
            {segments.map((trafficSegment) => {
              const reading = state.bySegment?.[trafficSegment.id];
              if (!reading) return null;

              return (
                <div key={trafficSegment.id} className="flex flex-col gap-1">
                  <h3 className="text-sm text-foreground">{trafficSegment.label}</h3>
                  <Reading label="carries" value={`${formatRps(reading.baseRps)} rps`} />
                  <Reading label="attempted" value={`${formatRps(reading.attemptedRps)} rps`} />
                  <Reading
                    label="timeout rate"
                    value={`${(reading.timeoutRate * 100).toFixed(1)}%`}
                  />
                  {reading.waitMs && (
                    <Reading
                      label="caller waits"
                      value={`${reading.waitMs.p99.toFixed(1)}ms p99`}
                      isWorse={reading.setsCallerWait?.p99 === true}
                    />
                  )}
                </div>
              );
            })}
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
              This is the call {nodeLabel(edge.from.node, design, components)} is waiting on. Of
              everything it calls synchronously, this one sets its p99
              {criticalSegmentLabel(state, segments) ?? ""}.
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
              <p key={limit.id} className="text-sm leading-relaxed text-muted-foreground-subtle">
                {limit.caption}
              </p>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

function SegmentField({ field, trafficSegment, isSegmentNamed }: SegmentFieldProps) {
  const { text, setText } = useTextBuffer(String(field.read(trafficSegment.id)));

  const handleChange = (raw: string): void => {
    setText(raw);
    field.onValueChange(trafficSegment.id, raw);
  };

  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">
        {field.label}
        {isSegmentNamed ? ` · ${trafficSegment.label}` : ""}
      </span>
      <Input
        type="number"
        className="font-mono"
        min={field.min}
        step={field.step ?? 1}
        placeholder={field.placeholder ?? ""}
        value={text}
        onChange={(event) => {
          handleChange(event.target.value);
        }}
      />
      <span className="text-sm text-muted-foreground-subtle">{field.hint}</span>
    </label>
  );
}

/**
 * What crossing this link costs, before the far end has done anything.
 *
 * **Beside `Mode` rather than in `numericFields`, because it is not per
 * segment.** Every other number on an edge is rendered once per traffic
 * segment; this one is a property of the link, and a "Network · Reads" box
 * next to a "Network · Writes" box would be inviting somebody to state that
 * their writes take a longer route than their reads to the same replica.
 *
 * `EdgeNameField`'s shape and its sparseness for the same reason: an empty box
 * REMOVES the key rather than storing a zero, so a design that has not been
 * told where its services sit says nothing rather than claiming one rack.
 */
function EdgeNetworkField({ edge }: { edge: Edge }) {
  const store = useDesignStore();
  const { text, setText } = useTextBuffer(
    edge.networkMs === undefined ? "" : String(edge.networkMs),
  );

  const commit = (raw: string): void => {
    setText(raw);

    const declared = raw === "" ? undefined : Number(raw);
    if (declared !== undefined && (!Number.isFinite(declared) || declared < 0)) return;

    store
      .getState()
      .dispatch(
        { op: "patchEdge", edgeId: edge.id, patch: { networkMs: declared } },
        declared === undefined ? "cleared network latency" : `set network latency ${declared}ms`,
        { coalesceKey: `networkMs:${edge.id}` },
      );
  };

  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">Network (ms)</span>
      <Input
        type="number"
        className="font-mono"
        min={0}
        step={1}
        placeholder="same rack"
        value={text}
        onChange={(event) => {
          commit(event.target.value);
        }}
      />
      <span className="text-sm text-muted-foreground-subtle">
        Round trip to the far end, before it does any work. Spent inside the timeout, not added to
        it.
      </span>
    </label>
  );
}

/**
 * The name this edge carries on the board.
 *
 * `NodeNameField`'s shape, and the same reason for it: `label` is sparse, so an
 * empty box means unnamed rather than named "". What differs is the
 * PLACEHOLDER — a node falls back to its component's name, which is a real
 * thing to show, and an edge falls back to a sentence built from the two nodes
 * it joins. That sentence is already under the heading, so the box says what
 * typing here would BUY rather than repeating it.
 *
 * Its own component because `useTextBuffer` is a hook and this is the field's
 * state, not the panel's — a second selected edge has a different buffer, which
 * the key on the panel already gives it.
 */
function EdgeNameField({ edge }: { edge: Edge }) {
  const store = useDesignStore();
  const { text, setText } = useTextBuffer(edge.label ?? "");

  const commit = (raw: string): void => {
    setText(raw);

    const named = raw.trim();
    /*
     * `undefined` REMOVES the key rather than storing `""`. `patchEdge` reads a
     * missing key back as `undefined` and `clearedBy` treats that as "clear it",
     * so this needs no command of its own — and the inverse it generates
     * restores the old name with no special case either.
     */
    store.getState().dispatch(
      {
        op: "patchEdge",
        edgeId: edge.id,
        patch: { label: named === "" ? undefined : named },
      },
      named === "" ? "cleared edge name" : `named edge ${named}`,
      // Coalesced per edge, so typing a name is one undo step, not one per
      // keystroke — `ParamField`'s bargain, for the same reason.
      { coalesceKey: `label:${edge.id}` },
    );
  };

  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">Name</span>
      <Input
        value={text}
        placeholder="Unnamed"
        onChange={(event) => {
          commit(event.target.value);
        }}
      />
      <span className="text-sm text-muted-foreground-subtle">
        Drawn beside this edge on the board. Empty draws nothing.
      </span>
    </label>
  );
}

/**
 * The way back to the generated route, and the only one there is.
 *
 * **The same word the two selects above it use, deliberately.** It said
 * "Straighten" first and that claims an outcome it does not produce: clearing
 * `via` hands the shape back to the router, which usually still turns two or
 * three times. What actually changes is WHO decides — which is exactly what
 * "Automatic" means one row up, for the sides.
 *
 * A route is pinned by anything that writes `via` — the auto-layout does it for
 * an edge it had to subdivide, and sliding a run does it here — so this is not
 * a claim about who drew what. Sliding writes waypoints and nothing on the
 * board takes them off again
 * — a handle that cleared the bend it sits on would be a second thing to hit at
 * the same place as the one that moves it. So the undo lives here, in the panel
 * that already owns "Automatic" for the two sides, and says the same thing
 * about the middle.
 *
 * Absent until there is something to clear, which is the reading a design
 * nobody has bent should get: a permanently greyed control is a claim that
 * something is missing.
 */
function EdgeBendsField({ edge }: { edge: Edge }) {
  const store = useDesignStore();
  const route = useDesign((state) => state.design.routes?.[edge.id]);
  const bends = route?.via?.length ?? 0;
  if (bends === 0) return null;

  const toAutomatic = () => {
    const next: EdgeRoute = { ...route };
    delete next.via;

    const label = "let the edge route itself";
    const isEmpty = next.from === undefined && next.to === undefined;

    store
      .getState()
      .dispatch(
        isEmpty
          ? { op: "unsetEdgeRoute", edgeId: edge.id }
          : { op: "setEdgeRoute", edgeId: edge.id, route: next },
        label,
      );
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">Bends</span>
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={toAutomatic}>
          Automatic
        </Button>
        <span className="text-sm text-muted-foreground-subtle">
          {bends === 1 ? "Pinned to 1 point" : `Pinned to ${bends.toString()} points`}
        </span>
      </div>
    </div>
  );
}

function EdgeSideFields({ edge }: { edge: Edge }) {
  const store = useDesignStore();
  const route = useDesign((state) => state.design.routes?.[edge.id]);

  const setSide = (end: "from" | "to", value: string) => {
    const side = value === AUTOMATIC ? undefined : (value as EdgeSide);
    const next: EdgeRoute = {
      ...route,
      ...(side ? { [end]: { side } } : {}),
    };
    if (!side) delete next[end];

    const label = `aimed the edge's ${end === "from" ? "start" : "end"}`;
    const isEmpty = next.from === undefined && next.to === undefined && next.via === undefined;

    store
      .getState()
      .dispatch(
        isEmpty
          ? { op: "unsetEdgeRoute", edgeId: edge.id }
          : { op: "setEdgeRoute", edgeId: edge.id, route: next },
        label,
      );
  };

  return (
    <div className="flex gap-3">
      {(["from", "to"] as const).map((end) => (
        <label key={end} className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm text-muted-foreground">
            {end === "from" ? "Leaves by" : "Arrives at"}
          </span>
          <FieldSelect
            value={route?.[end]?.side ?? AUTOMATIC}
            options={SIDE_OPTIONS}
            onValueChange={(value) => {
              setSide(end, value);
            }}
            ariaLabel={end === "from" ? "Leaves by" : "Arrives at"}
          />
        </label>
      ))}
    </div>
  );
}
