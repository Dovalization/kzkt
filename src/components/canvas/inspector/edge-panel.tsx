"use client";

import { type ReactNode, useId } from "react";

import {
  type EdgeKind,
  getEdgeDisplayName,
  getEdgeDisplayNameParts,
  getEdgeKind,
  getEdgeKindTitle,
  getNodeDisplayName,
} from "kzkt/design/display-name";
import { clampToBounds, EDGE_BOUNDS } from "kzkt/design/edge-bounds";
import { withoutEntries } from "kzkt/design/provenance";
import { buildRequestClassReach } from "kzkt/simulation/request-class-reach";
import {
  getRequestClassValue,
  getRequestClassValueOr,
  mergeByRequestClass,
  toModelLimits,
} from "kzkt/simulation/solver";
import { readWriteRequestClassesFrom, toSimpleWorkload } from "kzkt/simulation/workload";
import { ArrowLeftRight, Hourglass, RotateCwFadingClock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { InfoHint } from "@/components/ui/info-hint";
import { Input } from "@/components/ui/input";
import { SectionHeading } from "@/components/ui/section-heading";
import { Separator } from "@/components/ui/separator";
import { formatErrorRate, formatLatency, formatRps, toPercent, toShare } from "@/shared/lib/format";
import { splitFirstSentence } from "@/shared/lib/sentences";

import { useDesign, useDesignStore } from "../design-provider";
import { components } from "../registry";
import { useSolvedDesign } from "../solution-provider";
import { runWithUndoToast } from "../undo-toast";
import { useTextBuffer } from "../use-text-buffer";
import { FieldSelect } from "./field-select";
import { FigureInfo } from "./figure-source";
import { PinnedReadings } from "./pinned-readings";
import { Reading } from "./reading";

import type { Edge, EdgePatch, RetryPolicy } from "kzkt/design/design";
import type { EdgeState } from "kzkt/simulation/output";
import type { ModelLimit } from "kzkt/simulation/solver";
import type { RequestClass } from "kzkt/simulation/workload";

interface EdgePanelProps {
  edge: Edge;
  state: EdgeState | undefined;
}

/**
 * One per request class number on an edge: what to call it, how to read it off the
 * edge, and what to do when it changes.
 *
 * `read` returning `""` renders the placeholder — which is how "no timeout"
 * stays reachable from the UI rather than only from the initial state.
 */
interface RequestClassField {
  label: string;
  unit?: string;
  min: number;
  max?: number;
  /** Whole numbers everywhere except a field whose own domain is fractional
   *  — `Share`, kept to two decimal places below. Chrome's native
   *  `<input type="number">` rejects a typed "." outright when `step` is a
   *  whole number, so this is a real input constraint, not a display nicety. */
  step?: number;
  hint: string;
  placeholder?: string;
  read: (requestClassId: string) => number | "";
  onValueChange: (requestClassId: string, raw: string) => void;
  modelLimitIds?: readonly string[];
}

interface RequestClassFieldProps {
  field: RequestClassField;
  requestClass: RequestClass;
  /** Names the request class in the label. Pointless, and noisy, with only one. */
  isRequestClassNamed: boolean;
}

interface RequestClassFieldGroupProps {
  field: RequestClassField;
  requestClasses: readonly RequestClass[];
  isRequestClassNamed: boolean;
  modelLimits: readonly ModelLimit[];
}

const MODE_OPTIONS = [
  { value: "sync", label: "Synchronous — the caller waits" },
  { value: "async", label: "Asynchronous — the caller does not wait" },
  { value: "awaited", label: "Asynchronous — the caller waits for a reply" },
] as const;

/** The mark the board draws on an async or an awaited edge, in the tag that names its kind. */
const EDGE_KIND_ICON = {
  sync: null,
  async: <RotateCwFadingClock aria-hidden />,
  awaited: <Hourglass aria-hidden />,
} as const satisfies Record<EdgeKind, ReactNode>;

/** `none` stands for an absent fallback, which the model reads the same way. */
const FALLBACK_OPTIONS = [
  { value: "none", label: "None" },
  { value: "stale-cache", label: "Stale cache" },
  { value: "default-value", label: "Default value" },
  { value: "fail", label: "Fail fast" },
] as const;

/** Empty means no timeout — the caller waits forever, per invariant 6. */
const parseTimeoutMs = (raw: string): number | undefined => (raw === "" ? undefined : Number(raw));

/**
 * Which request class this edge is critical FOR, when that is not all of them.
 *
 * The sentence above it is true of the edge and vague about the traffic:
 * `setsCallerWait` on the headline is the worst request class's answer, so an edge
 * that sets the wait for writes and not for reads has always said "this is the
 * call it is waiting on" without saying which call. Per request class flags make the
 * qualifier available, and it is added only when it narrows something —
 * naming every request class would be the same sentence with a list stapled on.
 */
const getCriticalRequestClassLabel = (
  state: EdgeState,
  requestClasses: readonly RequestClass[],
): string | undefined => {
  const critical = requestClasses.filter(
    (each) => state.byRequestClass?.[each.id]?.setsCallerWait?.p99 === true,
  );
  if (critical.length === 0 || critical.length === requestClasses.length) return undefined;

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

  const requestClasses = workload.requestClasses;
  const requestClassIds = requestClasses.map((each) => each.id);
  const simpleWorkload = requestClasses.length === 1 ? toSimpleWorkload(workload) : undefined;
  const unsplitPair = simpleWorkload
    ? readWriteRequestClassesFrom(simpleWorkload.source, simpleWorkload.writeShare)
    : undefined;
  const carriesOptions = unsplitPair ?? (requestClasses.length > 1 ? requestClasses : []);
  const reachingSource = buildRequestClassReach(design.edges, requestClasses).get(edge.from.nodeId);
  // A class that cannot arrive at the source has no figure on this edge to set. A source that no
  // class reaches yet is still being wired, so the edge keeps the fields of every class.
  const arrivingRequestClasses =
    reachingSource === undefined
      ? requestClasses
      : requestClasses.filter((requestClass) => reachingSource.has(requestClass.id));
  // The solver gives a class this edge does not carry no traffic here, so its figures do nothing.
  // They stay in the file, and come back with the class's fields when it is ticked again.
  const carriedRequestClasses = arrivingRequestClasses.filter(
    (requestClass) => edge.carries === undefined || edge.carries.includes(requestClass.id),
  );
  const sourceName = getNodeDisplayName(edge.from.nodeId, design, components);
  const defaultCarriesHint = describeDefaultCarries(
    edge,
    design.edges,
    arrivingRequestClasses,
    sourceName,
  );

  const modeValue = edge.mode === "async" && edge.awaited === true ? "awaited" : edge.mode;
  const displayName = getEdgeDisplayNameParts(edge.id, design, components, requestClasses);
  const title = getEdgeDisplayName(edge.id, design, components, requestClasses);
  const kindTitle = getEdgeKindTitle(edge);
  const kindIcon = EDGE_KIND_ICON[getEdgeKind(edge)];
  // The tag names the kind, so a qualifier that is the kind would say it twice.
  const headerQualifier =
    displayName?.qualifier?.basis === "kind" ? undefined : displayName?.qualifier?.text;
  const timeoutRateText = state && formatErrorRate(state.timeoutRate);
  const callerWaitP99Text = state?.callerWaitMs && formatLatency(state.callerWaitMs.p99);
  const callerWaitP50Text = state?.callerWaitMs && formatLatency(state.callerWaitMs.p50);

  const setMode = (value: string) => {
    const isAwaited = value === "awaited";
    patchEdge(
      { mode: value === "sync" ? "sync" : "async", awaited: isAwaited ? true : undefined },
      "changed edge mode",
    );
  };

  // A patch that names `provenance` states the entries, so this removes a mark
  // and changes no value. ADR-040
  const confirm = (fields: readonly string[], label: string) => {
    patchEdge({ provenance: withoutEntries(edge.provenance, fields) }, label);
  };
  const confirmMode = () => {
    confirm(["mode"], "confirmed the call of the edge");
  };
  const confirmDirection = () => {
    confirm(["from", "to"], "confirmed the direction of the edge");
  };
  const reverse = () => {
    store.getState().dispatch({ op: "reverseEdge", edgeId: edge.id }, "reversed the edge");
  };

  const modeSource = edge.provenance?.mode?.source;
  // An import marks both ends together, and a reversal removes both.
  const directionSource = edge.provenance?.from?.source ?? edge.provenance?.to?.source;

  /**
   * `share` is a FRACTION on the document and a percentage in the field.
   *
   * The workload panel already made that choice for a request class's own share, so
   * an edge asking for `0.5` beside a panel asking for `50` would be one
   * concept with two spellings. Rounded to two places rather than to whole
   * percents, which is where that panel loses a three-way split: `1/3`
   * survives here as `33.33` and comes back as `0.3333`.
   */
  const setShare = (requestClassId: string, percentOfCallerTraffic: number) => {
    const share = mergeByRequestClass<number>(
      edge.trafficShare,
      requestClassId,
      percentOfCallerTraffic / 100,
      requestClassIds,
    );
    patchEdge({ trafficShare: share }, "changed share", `share:${edge.id}:${requestClassId}`);
  };

  const setFanout = (requestClassId: string, value: number) => {
    // `fanout` is required on `Edge`, and `mergeByRequestClass` only returns
    // `undefined` for an empty result — unreachable here, since `value` is
    // always a number. The fallback keeps the patch well-typed rather than
    // asserting that.
    const nextFanout =
      mergeByRequestClass<number>(edge.fanout, requestClassId, value, requestClassIds) ?? value;
    patchEdge({ fanout: nextFanout }, "changed fan-out", `fanout:${edge.id}:${requestClassId}`);
  };

  const setAttempts = (requestClassId: string, attempts: number) => {
    const current = getRequestClassValue<RetryPolicy>(edge.retry, requestClassId);
    const retry = mergeByRequestClass<RetryPolicy>(
      edge.retry,
      requestClassId,
      { ...current, attempts },
      requestClassIds,
    );
    patchEdge({ retry }, "changed retry attempts", `retry-attempts:${edge.id}:${requestClassId}`);
  };

  /**
   * A share of base load, entered as a percentage and stored as the fraction
   * `RetryPolicy.budgetShare` is declared in — the same conversion `setShare` makes,
   * in the same place, for the same reason: nobody writes 0.15 when they mean
   * fifteen percent, and a unit that converts at the call site converts twice
   * the day a second caller appears.
   */
  const setRetryBudget = (requestClassId: string, percentOfBaseLoad: number | undefined) => {
    const current = getRequestClassValue<RetryPolicy>(edge.retry, requestClassId);
    const attempts = current?.attempts ?? 1;
    const policy: RetryPolicy =
      percentOfBaseLoad === undefined
        ? { ...current, attempts }
        : { ...current, attempts, budgetShare: percentOfBaseLoad / 100 };

    // Removed rather than set to `undefined`: absence and `0` mean opposite
    // things here — no budget leaves the attempt count as the only bound, and a
    // budget of zero is a policy that never retries.
    if (percentOfBaseLoad === undefined) delete policy.budgetShare;

    const retry = mergeByRequestClass<RetryPolicy>(
      edge.retry,
      requestClassId,
      policy,
      requestClassIds,
    );
    patchEdge({ retry }, "changed retry budget", `retry-budget:${edge.id}:${requestClassId}`);
  };

  const setTimeoutMs = (requestClassId: string, value: number | undefined) => {
    const timeoutMs = mergeByRequestClass<number>(
      edge.timeoutMs,
      requestClassId,
      value,
      requestClassIds,
    );
    patchEdge({ timeoutMs }, "changed timeout", `timeout:${edge.id}:${requestClassId}`);
  };

  /**
   * Absent `carries` means every request class, so the edit is expressed as the set
   * of request classes still ticked and collapses back to absent when that is all
   * of them.
   *
   * Writing out the full list instead would be equivalent today and wrong
   * tomorrow: an edge that named every request class explicitly would silently
   * stop carrying the next request class anyone declares, which is the opposite of
   * what ticking every box says.
   *
   * With one plain class the boxes are Reads and Writes (A71), and the first
   * untick splits the class into the pair at its current mix. `setWorkload`
   * copies the class's edge values to both, so the edge is read again after it.
   */
  const writeCarries = (requestClassId: string, isCarried: boolean) => {
    const carriedIds = carriesOptions.map((each) => each.id);
    const current = store.getState().design.edges.find((each) => each.id === edge.id);
    const ticked = new Set(current?.carries ?? carriedIds);
    if (isCarried) ticked.add(requestClassId);
    else ticked.delete(requestClassId);

    const carried = carriedIds.filter((id) => ticked.has(id));
    patchEdge(
      { carries: carried.length === carriedIds.length ? undefined : carried },
      "changed which request classes this edge carries",
    );
  };

  /**
   * An untick drops traffic from every node past this edge, so it says so and offers Undo.
   * The split into Reads and Writes stays out of that Undo: the workload is not undoable
   * (ADR-009), and undoing only the split's edge values would key them to a class that is gone.
   */
  const setCarries = (requestClassId: string, isCarried: boolean) => {
    if (unsplitPair) store.getState().setWorkload({ ...workload, requestClasses: unsplitPair });
    if (isCarried) {
      writeCarries(requestClassId, isCarried);
      return;
    }
    const requestClassLabel =
      carriesOptions.find((each) => each.id === requestClassId)?.label ?? requestClassId;
    const edgeName = getEdgeDisplayName(edge.id, design, components, requestClasses);
    runWithUndoToast(
      store,
      () => {
        writeCarries(requestClassId, isCarried);
      },
      { title: `Requests of class ${requestClassLabel} no longer take ${edgeName}.` },
    );
  };

  const modelLimits = toModelLimits(edge);

  /**
   * The three per request class numbers, as data.
   *
   * Written out three times they diverged: fan-out wrote a scalar and
   * collapsed whatever wrapper was there, so with a second request class
   * editing one would have silently overwritten both. One shape means one
   * place for that to be right.
   */
  const numericFields: RequestClassField[] = [
    {
      label: "Fan-out",
      min: EDGE_BOUNDS.fanout.min,
      max: EDGE_BOUNDS.fanout.max,
      hint: "Downstream calls per inbound request. 1 is pass-through.",
      read: (requestClassId) => getRequestClassValueOr<number>(edge.fanout, requestClassId, 1),
      onValueChange: (requestClassId, raw) => {
        const fanout = clampToBounds(Number(raw), EDGE_BOUNDS.fanout);
        if (fanout !== undefined) setFanout(requestClassId, fanout);
      },
    },
    {
      /*
       * Absent means 1, and that is worth stating because the obvious guess is wrong: an undeclared branch
       * does not split its caller's traffic, it sends the FULL rate down every path.
       *
       * Nothing checks that the outbound shares of a node sum to 100%, and nothing should (invariant 6). A
       * branch summing to 140% is a claim worth a RULE, not a field that refuses to take the number.
       */
      label: "Share",
      unit: "%",
      min: 0,
      step: 0.01,
      hint: "Fraction of the caller's traffic taking this path. 100 is all of it.",
      read: (requestClassId) =>
        Math.round(getRequestClassValueOr<number>(edge.trafficShare, requestClassId, 1) * 10000) /
        100,
      onValueChange: (requestClassId, raw) => {
        setShare(requestClassId, Number(raw));
      },
    },
    {
      label: "Attempts",
      min: EDGE_BOUNDS.attempts.min,
      max: EDGE_BOUNDS.attempts.max,
      hint: "1 is no retry. Bounds how far a failure can amplify load.",
      modelLimitIds: ["retry-backoff"],
      read: (requestClassId) =>
        getRequestClassValueOr<RetryPolicy>(edge.retry, requestClassId, { attempts: 1 }).attempts,
      onValueChange: (requestClassId, raw) => {
        const attempts = clampToBounds(Number(raw), EDGE_BOUNDS.attempts);
        if (attempts !== undefined) setAttempts(requestClassId, attempts);
      },
    },
    {
      // The industry term, because `retry.storm`'s explain tells the
      // user "the thing that actually bounds it is a retry budget" — and a
      // control named anything else leaves that advice pointing at nothing
      // somebody can find. Whether every user already knows the term is not
      // the question; the tool teaches it in the finding, and then has to be
      // consistent with itself.
      //
      // "% of base" rather than a bare "%", because THAT part genuinely is
      // ambiguous — requests retried, attempts spent and traffic added are
      // three different denominators. `Share` above gets away with a bare
      // percent only because a share of the caller's traffic is the one thing
      // it could mean.
      label: "Retry budget",
      unit: "% of base",
      min: 0,
      step: 1,
      placeholder: "none",
      hint: "The most extra load retries may add. 10 means this edge never carries more than 1.1× what it would with none.",
      read: (requestClassId) => {
        const budget = getRequestClassValue<RetryPolicy>(edge.retry, requestClassId)?.budgetShare;
        return budget === undefined ? "" : Math.round(budget * 10000) / 100;
      },
      onValueChange: (requestClassId, raw) => {
        setRetryBudget(requestClassId, raw === "" ? undefined : Number(raw));
      },
    },
    {
      label: "Timeout",
      unit: "ms",
      min: 0,
      placeholder: "none",
      hint: "Empty means the caller waits forever. Lowers p99, raises error rate.",
      read: (requestClassId) => getRequestClassValue<number>(edge.timeoutMs, requestClassId) ?? "",
      onValueChange: (requestClassId, raw) => {
        setTimeoutMs(requestClassId, parseTimeoutMs(raw));
      },
    },
  ];

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <h2 className="text-base font-semibold">{displayName?.ends ?? title}</h2>
        <div data-slot="edge-kind" className="flex min-w-0 items-center gap-2">
          <Badge variant="outline">
            {kindIcon}
            {kindTitle}
          </Badge>
          {headerQualifier !== undefined && (
            <span
              title={headerQualifier}
              className="min-w-0 truncate text-sm text-muted-foreground"
            >
              {headerQualifier}
            </span>
          )}
        </div>
      </header>

      {state && (
        <>
          <Separator />
          <PinnedReadings label={`${title}, now`}>
            <Reading label="Carries" value={`${formatRps(state.baseRps)} rps`} />
            <Reading label="Amplification" value={`${state.amplification.toFixed(2)}×`} />
            <Reading label="Timeout rate" value={timeoutRateText ?? ""} />
            {/*
            What the CALLER waits here, which is not what the target takes: an
            edge widens its target's tail for fan-out, truncates it at the
            timeout, and multiplies by the attempts its failure rate provokes.
            Both tracks, because behind a cache they can name different children.

            Deliberately NOT a percentage of the caller's budget. `callWaitMs`
            is a max over siblings rather than a sum, so no such share exists
            and printing one would invent it. `EdgeState` says so at length.
          */}
            {callerWaitP99Text !== undefined && callerWaitP50Text !== undefined && (
              <>
                <Reading label="Caller wait p99" value={callerWaitP99Text} />
                {state.setsCallerWait?.p99 === true && (
                  <p className="text-xs text-muted-foreground-subtle">
                    This is the call {getNodeDisplayName(edge.from.nodeId, design, components)} is
                    waiting on. Of everything it calls synchronously, this one sets its p99
                    {getCriticalRequestClassLabel(state, requestClasses) ?? ""}.
                  </p>
                )}
                <Reading label="Caller wait p50" value={callerWaitP50Text} />
              </>
            )}
          </PinnedReadings>
        </>
      )}

      {/*
        The same readings, per request class — where the headline above is a collapse.

        This is what the vector is FOR. Behind a cache, reads are absorbed and
        writes go through untouched, so one edge can be quiet for one request class
        and timing out on another, and the blended figure above describes
        neither. The solver has always computed these and thrown them away at
        the collapse; there was nowhere to put them until here.

        Only past one request class, because with one the headline IS the request class and
        a second copy of it would read as a second measurement.
      */}
      {state?.byRequestClass && requestClasses.length > 1 && (
        <>
          <Separator />
          <section className="flex flex-col gap-3 p-4">
            {requestClasses.map((requestClass) => {
              const reading = state.byRequestClass?.[requestClass.id];
              if (!reading) return null;
              const classTimeoutRateText = formatErrorRate(reading.timeoutRate);
              const classWaitP99Text = reading.waitMs && formatLatency(reading.waitMs.p99);

              return (
                <div key={requestClass.id} className="flex flex-col gap-1">
                  <h3 className="text-sm text-foreground">{requestClass.label}</h3>
                  <Reading label="Carries" value={`${formatRps(reading.baseRps)} rps`} />
                  <Reading label="Timeout rate" value={classTimeoutRateText} />
                  {classWaitP99Text !== undefined && (
                    <Reading
                      label="Caller wait p99"
                      value={classWaitP99Text}
                      isWorse={reading.setsCallerWait?.p99 === true}
                    />
                  )}
                </div>
              );
            })}
          </section>
        </>
      )}

      <Separator />
      <section className="flex flex-col gap-3 p-4">
        <EdgeLabelField edge={edge} />
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-baseline gap-2 text-sm text-muted-foreground">
            Direction
            {directionSource && (
              <FigureInfo
                figure="Direction"
                source={directionSource}
                offered={["stated"]}
                onChoose={confirmDirection}
              />
            )}
          </span>
          <Button variant="outline" size="xs" onClick={reverse}>
            <ArrowLeftRight />
            Reverse
          </Button>
        </div>

        <div className="flex flex-col gap-1">
          <span className="flex items-baseline gap-2 text-sm text-muted-foreground">
            Call
            {modeSource && (
              <FigureInfo
                figure="Call"
                source={modeSource}
                offered={["stated"]}
                onChoose={confirmMode}
              />
            )}
          </span>
          <FieldSelect
            value={modeValue}
            options={MODE_OPTIONS}
            onValueChange={setMode}
            ariaLabel="Call"
          />
          <ModelLimitNotes limits={modelLimits} ids={["async-latency"]} />
        </div>

        <EdgeNetworkField edge={edge} />

        {/*
          With one class that is not a plain read/write mix, there is no choice
          to make: "carries: [x] User traffic" can only stop all traffic.
        */}
        {carriesOptions.length > 0 && (
          <fieldset className="flex flex-col gap-1">
            <SectionHeading as="legend">Carries</SectionHeading>
            {carriesOptions.map((requestClass) => (
              <label key={requestClass.id} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={edge.carries === undefined || edge.carries.includes(requestClass.id)}
                  onCheckedChange={(checked) => {
                    setCarries(requestClass.id, checked);
                  }}
                />
                <span className="text-foreground">{requestClass.label}</span>
              </label>
            ))}
            {defaultCarriesHint && (
              <span className="text-xs text-muted-foreground-subtle">{defaultCarriesHint}</span>
            )}
            <span className="text-xs text-muted-foreground-subtle">
              Untick to route a request class around this edge — writes past a cache, say.
            </span>
          </fieldset>
        )}

        {numericFields.map((field) => (
          <RequestClassFieldGroup
            key={field.label}
            field={field}
            requestClasses={carriedRequestClasses}
            isRequestClassNamed={requestClasses.length > 1}
            modelLimits={modelLimits}
          />
        ))}

        <div className="flex flex-col gap-1">
          <EdgeBreakerField edge={edge} />
          <ModelLimitNotes limits={modelLimits} ids={["circuit-breaker"]} />
        </div>
        <div className="flex flex-col gap-1">
          <EdgeFallbackField edge={edge} />
          <ModelLimitNotes
            limits={modelLimits}
            ids={["fallback-stale-cache", "fallback-default-value", "fallback-shed"]}
          />
        </div>
      </section>
    </div>
  );
}

/**
 * What the model does not cover about this edge, under the field it is about. The findings
 * list would rank it, and count it in a total that means "things wrong with your design".
 */
function ModelLimitNotes({
  limits,
  ids,
}: {
  limits: readonly ModelLimit[];
  ids: readonly string[];
}) {
  const shown = limits.filter((limit) => ids.includes(limit.id));

  return shown.map((limit) => (
    <p key={limit.id} className="text-xs leading-relaxed text-muted-foreground-subtle">
      {limit.caption}
    </p>
  ));
}

/** One field for each class the edge carries, under one helper. */
function RequestClassFieldGroup({
  field,
  requestClasses,
  isRequestClassNamed,
  modelLimits,
}: RequestClassFieldGroupProps) {
  if (requestClasses.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      {requestClasses.map((requestClass) => (
        <RequestClassField
          key={requestClass.id}
          field={field}
          requestClass={requestClass}
          isRequestClassNamed={isRequestClassNamed}
        />
      ))}
      <span className="text-xs text-muted-foreground-subtle">{field.hint}</span>
      <ModelLimitNotes limits={modelLimits} ids={field.modelLimitIds ?? []} />
    </div>
  );
}

function RequestClassField({ field, requestClass, isRequestClassNamed }: RequestClassFieldProps) {
  const { text, setText, resetText } = useTextBuffer(String(field.read(requestClass.id)));

  const handleChange = (raw: string): void => {
    setText(raw);
    field.onValueChange(requestClass.id, raw);
  };

  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">
        {field.label}
        {isRequestClassNamed ? ` · ${requestClass.label}` : ""}
      </span>
      <Input
        type="number"
        className="font-mono"
        min={field.min}
        max={field.max}
        step={field.step ?? 1}
        unit={field.unit}
        placeholder={field.placeholder ?? ""}
        value={text}
        onChange={(event) => {
          handleChange(event.target.value);
        }}
        onBlur={resetText}
      />
    </label>
  );
}

/**
 * Says that this edge carries every class by default, where another edge out of its source
 * leaves out a class that arrives there. A new edge carries every class, and a user who split
 * the traffic on the other edges did not choose that for this one.
 */
const describeDefaultCarries = (
  edge: Edge,
  edges: readonly Edge[],
  arriving: readonly RequestClass[],
  sourceName: string,
): string | undefined => {
  const isFilteredBeside = edges.some(
    (other) =>
      other.id !== edge.id &&
      other.from.nodeId === edge.from.nodeId &&
      other.carries !== undefined &&
      arriving.some((requestClass) => !other.carries?.includes(requestClass.id)),
  );
  const isDefaultAmongFilters =
    edge.carries === undefined && arriving.length >= 2 && isFilteredBeside;
  if (!isDefaultAmongFilters) return undefined;

  const carried = arriving.length === 2 ? "both" : `all ${arriving.length.toString()}`;
  return `Carries ${carried} request classes, the default. Other edges from ${sourceName} carry fewer.`;
};

/** A field's label, with the button for the rest of its help beside it and outside the label. */
function FieldHeading({ label, inputId, help }: { label: string; inputId: string; help: string }) {
  return (
    <span className="flex items-baseline gap-1.5 text-sm text-muted-foreground">
      <label htmlFor={inputId}>{label}</label>
      <InfoHint subject={label} text={help} />
    </span>
  );
}

function FieldHelp({ text }: { text: string }) {
  const { first } = splitFirstSentence(text);

  return <span className="text-xs text-muted-foreground-subtle">{first}</span>;
}

/**
 * What crossing this link costs, before the far end has done anything.
 *
 * **Beside `Mode` rather than in `numericFields`, because it is not per
 * request class.** Every other number on an edge is rendered once per traffic
 * request class; this one is a property of the link, and a "Network · Reads" box
 * next to a "Network · Writes" box would be inviting somebody to state that
 * their writes take a longer route than their reads to the same replica.
 *
 * `EdgeLabelField`'s shape and its sparseness for the same reason: an empty box
 * REMOVES the key rather than storing a zero, so a design that has not been
 * told where its services sit says nothing rather than claiming one rack.
 */
/**
 * The open share is the one figure of a breaker that the model reads. A breaker
 * that a file declares with a timing keeps it when the share is cleared.
 */
const BREAKER_HELP =
  "Your estimate of how often it is open, as a percent. That share of calls fails at once and never reaches the far end. The model cannot trip or close a breaker.";

function EdgeBreakerField({ edge }: { edge: Edge }) {
  const store = useDesignStore();
  const inputId = useId();
  const breaker = edge.circuitBreaker;
  const shownPercent = breaker?.openShare === undefined ? "" : String(toPercent(breaker.openShare));
  const { text, setText, resetText } = useTextBuffer(shownPercent);

  const commit = (raw: string): void => {
    setText(raw);

    const openShare = raw === "" ? undefined : toShare(Number(raw));
    if (openShare !== undefined && !(openShare >= 0 && openShare <= 1)) return;

    const { openShare: _cleared, ...timing } = breaker ?? {};
    const hasTiming = Object.keys(timing).length > 0;
    const next =
      openShare !== undefined ? { ...timing, openShare } : hasTiming ? timing : undefined;

    store
      .getState()
      .dispatch(
        { op: "patchEdge", edgeId: edge.id, patch: { circuitBreaker: next } },
        openShare === undefined
          ? "cleared breaker open share"
          : `set breaker open share ${String(toPercent(openShare))}%`,
        { coalesceKey: `breaker:${edge.id}` },
      );
  };

  return (
    <div className="flex flex-col gap-1">
      <FieldHeading label="Circuit breaker, open share" inputId={inputId} help={BREAKER_HELP} />
      <Input
        id={inputId}
        type="number"
        className="font-mono"
        unit="%"
        min={0}
        max={100}
        step={1}
        placeholder="no breaker"
        value={text}
        onChange={(event) => {
          commit(event.target.value);
        }}
        onBlur={resetText}
      />
      <FieldHelp text={BREAKER_HELP} />
    </div>
  );
}

const FALLBACK_HELP =
  "Stale cache and default value count a failed call as answered. The model does not judge how good that answer is. Fail fast changes the wait, not the errors.";

function EdgeFallbackField({ edge }: { edge: Edge }) {
  const store = useDesignStore();
  const fallbackValue = edge.fallback ?? "none";

  const setFallback = (value: string) => {
    const chosen = FALLBACK_OPTIONS.find((option) => option.value === value)?.value;
    const fallback = chosen === undefined || chosen === "none" ? undefined : chosen;
    store
      .getState()
      .dispatch(
        { op: "patchEdge", edgeId: edge.id, patch: { fallback } },
        fallback === undefined ? "cleared fallback" : `set fallback ${fallback}`,
      );
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-baseline gap-1.5 text-sm text-muted-foreground">
        Fallback
        <InfoHint subject="Fallback" text={FALLBACK_HELP} />
      </span>
      <FieldSelect
        value={fallbackValue}
        options={FALLBACK_OPTIONS}
        onValueChange={setFallback}
        ariaLabel="Fallback"
      />
      <FieldHelp text={FALLBACK_HELP} />
    </div>
  );
}

const NETWORK_HELP =
  "Round trip to the far end, before it does any work. Spent inside the timeout, not added to it.";

function EdgeNetworkField({ edge }: { edge: Edge }) {
  const inputId = useId();
  const store = useDesignStore();
  const { text, setText, resetText } = useTextBuffer(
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
    <div className="flex flex-col gap-1">
      <FieldHeading label="Network" inputId={inputId} help={NETWORK_HELP} />
      <Input
        id={inputId}
        type="number"
        className="font-mono"
        min={0}
        step={1}
        placeholder="none (same rack)"
        unit="ms"
        value={text}
        onChange={(event) => {
          commit(event.target.value);
        }}
        onBlur={resetText}
      />
      <FieldHelp text={NETWORK_HELP} />
    </div>
  );
}

/**
 * The text that the board draws beside this edge. An edge is named by its ends, so this is a
 * label and not a name.
 *
 * `label` is sparse, as a node's is: an empty box removes the key rather than storing "".
 * Its own component because `useTextBuffer` is a hook and this is the field's state, not the
 * panel's.
 */
function EdgeLabelField({ edge }: { edge: Edge }) {
  const store = useDesignStore();
  const { text, setText } = useTextBuffer(edge.label ?? "");

  const commit = (raw: string): void => {
    setText(raw);

    const labelText = raw.trim();
    /*
     * `undefined` REMOVES the key rather than storing `""`. `patchEdge` reads a
     * missing key back as `undefined` and `clearedBy` treats that as "clear it",
     * so this needs no command of its own — and the inverse it generates
     * restores the old label with no special case either.
     */
    store.getState().dispatch(
      {
        op: "patchEdge",
        edgeId: edge.id,
        patch: { label: labelText === "" ? undefined : labelText },
      },
      labelText === "" ? "cleared edge label" : `labelled edge ${labelText}`,
      // Coalesced per edge, so typing a label is one undo step, not one per
      // keystroke — `ParamField`'s bargain, for the same reason.
      { coalesceKey: `label:${edge.id}` },
    );
  };

  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">Label</span>
      <Input
        value={text}
        placeholder="none"
        onChange={(event) => {
          commit(event.target.value);
        }}
      />
      <span className="text-xs text-muted-foreground-subtle">
        Shows beside this edge on the board. Empty shows nothing.
      </span>
    </label>
  );
}
