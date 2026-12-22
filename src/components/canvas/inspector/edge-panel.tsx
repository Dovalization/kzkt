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
  toModelLimits,
} from "kzkt/simulation/solver";
import { readWriteRequestClassesFrom, toSimpleWorkload } from "kzkt/simulation/workload";
import { ArrowLeftRight, Hourglass, RotateCwFadingClock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { formatErrorRate, formatLatency, formatRps, plural, toPercent } from "@/shared/lib/format";

import { useDesign, useDesignStore } from "../design-provider";
import { components } from "../registry";
import { useSolvedDesign } from "../solution-provider";
import { SubjectLink } from "../subject-link";
import { runWithUndoToast } from "../undo-toast";
import { useTextBuffer } from "../use-text-buffer";
import { CallerWaitReading } from "./caller-wait-reading";
import {
  CarriesLine,
  EdgeBreakerField,
  EdgeFallbackField,
  EdgeNetworkField,
  toSourceMark,
} from "./edge-fields";
import { FieldSelect } from "./field-select";
import { PinnedReadings } from "./pinned-readings";
import { Reading } from "./reading";
import { ClassLines, RequestClassSection } from "./request-class-section";
import { SecondEdgeOffer } from "./second-edge-offer";
import { SelectionActionsMenu } from "./selection-actions-menu";
import { LineInput, SettingGroup, SettingLine } from "./setting-line";
import {
  getSharedValue,
  hasOwnValue,
  withLinkedClass,
  withoutOwnValue,
  withOwnValue,
  withSharedValue,
  withUnlinkedClass,
} from "./shared-class-value";

import type { LinkKey } from "./edge-fields";
import type { ChosenSource } from "./figure-source";
import type { RequestClassLink, RequestClassSectionProps } from "./request-class-section";
import type { LinkedSubject } from "@/board/subject-links";
import type { Edge, EdgePatch, RetryPolicy } from "kzkt/design/design";
import type { EdgeState } from "kzkt/simulation/output";
import type { ByRequestClass } from "kzkt/simulation/solver/by-request-class";
import type { RequestClass } from "kzkt/simulation/workload";

interface EdgePanelProps {
  edge: Edge;
  state: EdgeState | undefined;
}

/** What a link's undo label calls each field. Attempts and the budget are one retry. */
const LINK_NAME: Record<LinkKey, string> = {
  fanout: "fan-out",
  trafficShare: "share",
  retry: "retry",
  timeoutMs: "timeout",
};

const RETRY_NOTE = "Marks the attempts and the retry budget together.";
const CARRIES_HELP = "Untick to route a request class around this edge, as writes past a cache.";
/** An import's mark on the call or the direction is confirmed, and nothing else is offered. */
const CONFIRM_ONLY: readonly ChosenSource[] = ["stated"];
const RETRY_EVERY_CLASS_NOTE = "Marks the attempts and the retry budget together, for every class.";

const MODE_OPTIONS = [
  { value: "sync", label: "Sync" },
  { value: "async", label: "Async" },
  { value: "awaited", label: "Awaited" },
] as const;

const CALL_HELP =
  "Sync: the caller waits. Async: the caller does not wait. Awaited: async, and the caller waits for the reply.";

/** The mark the board draws on an async or an awaited edge, in the tag that names its kind. */
const EDGE_KIND_ICON = {
  sync: null,
  async: <RotateCwFadingClock aria-hidden />,
  awaited: <Hourglass aria-hidden />,
} as const satisfies Record<EdgeKind, ReactNode>;

/** `none` stands for an absent fallback, which the model reads the same way. */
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
  const source: LinkedSubject = { kind: "node", nodeId: edge.from.nodeId };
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

  /** An edit changes the class's own value where it has one, and the shared value where not. */
  const withClassValue = <Value,>(
    current: ByRequestClass<Value> | undefined,
    requestClassId: string,
    value: Value | undefined,
  ): ByRequestClass<Value> | undefined => {
    if (!hasOwnValue(current, requestClassId)) return withSharedValue(current, value);
    if (value !== undefined) return withOwnValue(current, requestClassId, value);
    // An own value cannot be "none" yet, so clearing it gives the class the shared value again.
    return withoutOwnValue(current, requestClassId);
  };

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
    const share = withClassValue<number>(
      edge.trafficShare,
      requestClassId,
      percentOfCallerTraffic / 100,
    );
    patchEdge({ trafficShare: share }, "changed share", `share:${edge.id}:${requestClassId}`);
  };

  const setFanout = (requestClassId: string, value: number) => {
    // `fanout` is required on `Edge`, and a write of a number never clears it.
    const nextFanout = withClassValue<number>(edge.fanout, requestClassId, value) ?? value;
    patchEdge({ fanout: nextFanout }, "changed fan-out", `fanout:${edge.id}:${requestClassId}`);
  };

  const setAttempts = (requestClassId: string, attempts: number) => {
    const current = getRequestClassValue<RetryPolicy>(edge.retry, requestClassId);
    const retry = withClassValue<RetryPolicy>(edge.retry, requestClassId, { ...current, attempts });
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

    const retry = withClassValue<RetryPolicy>(edge.retry, requestClassId, policy);
    patchEdge({ retry }, "changed retry budget", `retry-budget:${edge.id}:${requestClassId}`);
  };

  const setTimeoutMs = (requestClassId: string, value: number | undefined) => {
    const timeoutMs = withClassValue<number>(edge.timeoutMs, requestClassId, value);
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
  const isRequestClassNamed = requestClasses.length > 1;
  const isCarried = (requestClassId: string): boolean =>
    edge.carries === undefined || edge.carries.includes(requestClassId);
  const carriesHelp = [CARRIES_HELP, defaultCarriesHint].filter(Boolean).join(" ");

  const directionMark = toSourceMark(directionSource);
  const callMark = toSourceMark(modeSource);
  const directionLabel = (
    <span className="inline-flex items-center gap-1.5">
      Direction
      {directionMark}
    </span>
  );
  const callLabel = (
    <span className="inline-flex items-center gap-1.5">
      Call
      {callMark}
    </span>
  );
  const directionAbout = directionSource && [
    {
      name: "Direction",
      source: { source: directionSource, offered: CONFIRM_ONLY, onChoose: confirmDirection },
    },
  ];
  const callSource = modeSource && {
    source: modeSource,
    offered: CONFIRM_ONLY,
    onChoose: confirmMode,
  };
  const callAbout = [{ name: "Call", help: CALL_HELP, source: callSource }];

  const clearByRequestClass = <Value,>(
    key: "trafficShare" | "timeoutMs" | "retry",
    current: ByRequestClass<Value> | undefined,
    requestClassId: string,
    label: string,
  ) => {
    patchEdge({ [key]: withClassValue<Value>(current, requestClassId, undefined) }, label);
  };

  // The attempts go back to 1. A policy with no budget left then says nothing, so it goes.
  const clearAttempts = (requestClassId: string) => {
    const current = getRequestClassValue<RetryPolicy>(edge.retry, requestClassId);
    if (current?.budgetShare === undefined) {
      clearByRequestClass<RetryPolicy>(
        "retry",
        edge.retry,
        requestClassId,
        "cleared retry attempts",
      );
      return;
    }
    setAttempts(requestClassId, 1);
  };

  /**
   * The three per request class numbers, as data.
   *
   * Written out three times they diverged: fan-out wrote a scalar and
   * collapsed whatever wrapper was there, so with a second request class
   * editing one would have silently overwritten both. One shape means one
   * place for that to be right.
   */
  const numericFields: RequestClassSectionProps["fields"] = [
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
      sourceKey: "fanout",
      defaultText: "1",
      isStated: (requestClassId) =>
        getRequestClassValueOr<number>(edge.fanout, requestClassId, 1) !== 1,
      clear: (requestClassId) => {
        setFanout(requestClassId, 1);
      },
      everyClassNote: "Marks the fan-out for every class.",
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
      sourceKey: "trafficShare",
      defaultText: "100%",
      isStated: (requestClassId) =>
        getRequestClassValue<number>(edge.trafficShare, requestClassId) !== undefined,
      clear: (requestClassId) => {
        clearByRequestClass<number>(
          "trafficShare",
          edge.trafficShare,
          requestClassId,
          "cleared share",
        );
      },
      everyClassNote: "Marks the share for every class.",
    },
    {
      label: "Attempts",
      min: EDGE_BOUNDS.attempts.min,
      max: EDGE_BOUNDS.attempts.max,
      hint: "1 is no retry. Bounds how far a failure can amplify load.",
      read: (requestClassId) =>
        getRequestClassValueOr<RetryPolicy>(edge.retry, requestClassId, { attempts: 1 }).attempts,
      onValueChange: (requestClassId, raw) => {
        const attempts = clampToBounds(Number(raw), EDGE_BOUNDS.attempts);
        if (attempts !== undefined) setAttempts(requestClassId, attempts);
      },
      sourceKey: "retry",
      defaultText: "1",
      isStated: (requestClassId) =>
        (getRequestClassValue<RetryPolicy>(edge.retry, requestClassId)?.attempts ?? 1) !== 1,
      clear: clearAttempts,
      oneClassNote: RETRY_NOTE,
      everyClassNote: RETRY_EVERY_CLASS_NOTE,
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
      sourceKey: "retry",
      defaultText: "none",
      isStated: (requestClassId) =>
        getRequestClassValue<RetryPolicy>(edge.retry, requestClassId)?.budgetShare !== undefined,
      clear: (requestClassId) => {
        setRetryBudget(requestClassId, undefined);
      },
      oneClassNote: RETRY_NOTE,
      everyClassNote: RETRY_EVERY_CLASS_NOTE,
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
      sourceKey: "timeoutMs",
      defaultText: "none",
      isStated: (requestClassId) =>
        getRequestClassValue<number>(edge.timeoutMs, requestClassId) !== undefined,
      clear: (requestClassId) => {
        setTimeoutMs(requestClassId, undefined);
      },
      everyClassNote: "Marks the timeout for every class.",
    },
  ];

  const buildLinkedPatch: Record<LinkKey, (requestClassId: string) => EdgePatch> = {
    fanout: (requestClassId) => ({ fanout: withLinkedClass(edge.fanout, requestClassId) ?? 1 }),
    trafficShare: (requestClassId) => ({
      trafficShare: withLinkedClass(edge.trafficShare, requestClassId),
    }),
    retry: (requestClassId) => ({ retry: withLinkedClass(edge.retry, requestClassId) }),
    timeoutMs: (requestClassId) => ({ timeoutMs: withLinkedClass(edge.timeoutMs, requestClassId) }),
  };

  // Unlinking keeps the value that shows, so an absent one becomes what it means.
  const buildUnlinkedPatch: Record<LinkKey, (requestClassId: string) => EdgePatch> = {
    fanout: (requestClassId) => ({
      fanout: withUnlinkedClass(edge.fanout, requestClassId, 1) ?? 1,
    }),
    trafficShare: (requestClassId) => ({
      trafficShare: withUnlinkedClass(edge.trafficShare, requestClassId, 1),
    }),
    retry: (requestClassId) => ({
      retry: withUnlinkedClass<RetryPolicy>(edge.retry, requestClassId, { attempts: 1 }),
    }),
    timeoutMs: (requestClassId) => ({
      timeoutMs: withUnlinkedClass(edge.timeoutMs, requestClassId, undefined),
    }),
  };

  const sharedRetry = getSharedValue(edge.retry) ?? { attempts: 1 };
  const sharedTimeoutMs = getSharedValue(edge.timeoutMs);
  const sharedRetryBudget =
    sharedRetry.budgetShare === undefined
      ? ""
      : `, a budget of ${String(toPercent(sharedRetry.budgetShare))}%`;
  const sharedText: Record<LinkKey, string> = {
    fanout: `fan-out of ${String(getSharedValue(edge.fanout) ?? 1)}`,
    trafficShare: `share of ${String(toPercent(getSharedValue(edge.trafficShare) ?? 1))}%`,
    retry: `${plural(sharedRetry.attempts, "attempt", "attempts")}${sharedRetryBudget}`,
    timeoutMs:
      sharedTimeoutMs === undefined ? "value, no timeout" : `${String(sharedTimeoutMs)} ms`,
  };

  const link: RequestClassLink = {
    isLinked: (key, requestClassId) => !hasOwnValue<unknown>(edge[key], requestClassId),
    canUnlink: (key, requestClassId) =>
      key !== "timeoutMs" || getRequestClassValue(edge.timeoutMs, requestClassId) !== undefined,
    onLinkChange: (key, requestClassId, isLinked) => {
      const requestClassLabel =
        requestClasses.find((each) => each.id === requestClassId)?.label ?? requestClassId;
      const label = isLinked
        ? `linked the ${LINK_NAME[key]} of ${requestClassLabel}`
        : `gave ${requestClassLabel} its own ${LINK_NAME[key]}`;
      const patch = isLinked
        ? buildLinkedPatch[key](requestClassId)
        : buildUnlinkedPatch[key](requestClassId);
      patchEdge(patch, label);
    },
    describeShared: (key) => sharedText[key],
  };
  const arrivingIds = new Set(arrivingRequestClasses.map((each) => each.id));
  const [onlyClass] = carriedRequestClasses;

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-1 p-4">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 text-base font-semibold">{displayName?.ends ?? title}</h2>
          <SelectionActionsMenu />
        </div>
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
        <SecondEdgeOffer edgeId={edge.id} />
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
                <CallerWaitReading p99Text={callerWaitP99Text} p50Text={callerWaitP50Text} />
                {state.setsCallerWait?.p99 === true && (
                  <p className="text-xs text-muted-foreground-subtle">
                    This is the call <SubjectLink subject={source} /> is waiting on. Of everything
                    it calls synchronously, this one sets its p99
                    {getCriticalRequestClassLabel(state, requestClasses) ?? ""}.
                  </p>
                )}
              </>
            )}
          </PinnedReadings>
        </>
      )}

      <Separator />
      <SettingGroup>
        <EdgeLabelField edge={edge} />
        {directionSource && (
          <SettingLine label={directionLabel} about={directionAbout}>
            <Button variant="outline" size="xs" onClick={reverse}>
              <ArrowLeftRight />
              Reverse
            </Button>
          </SettingLine>
        )}
        <SettingLine label={callLabel} about={callAbout}>
          <FieldSelect
            value={modeValue}
            options={MODE_OPTIONS}
            onValueChange={setMode}
            ariaLabel="Call"
          />
        </SettingLine>
        <EdgeNetworkField edge={edge} />
      </SettingGroup>

      <Separator />
      {isRequestClassNamed ? (
        <RequestClassSection
          key={edge.id}
          edge={edge}
          state={state}
          fields={numericFields}
          requestClasses={requestClasses}
          arrivingIds={arrivingIds}
          sourceName={sourceName}
          isCarried={isCarried}
          onCarriedChange={setCarries}
          carriesHelp={carriesHelp}
          link={link}
        />
      ) : (
        <SettingGroup heading="Request classes">
          {/*
            With one class that is not a plain read/write mix, there is no choice
            to make: "carries: [x] User traffic" can only stop all traffic.
          */}
          {carriesOptions.length > 0 && (
            <CarriesLine
              options={carriesOptions}
              isCarried={isCarried}
              onCarriedChange={setCarries}
              help={carriesHelp}
            />
          )}
          {onlyClass && (
            <ClassLines
              edge={edge}
              fields={numericFields}
              requestClass={onlyClass}
              isOnlyClass
              otherClasses={[]}
            />
          )}
        </SettingGroup>
      )}

      <Separator />
      <SettingGroup heading="When it fails">
        <EdgeBreakerField edge={edge} />
        <EdgeFallbackField edge={edge} />
      </SettingGroup>

      <Separator />
      <EdgeNotesField edge={edge} />

      {modelLimits.length > 0 && (
        <>
          <Separator />
          <section className="flex flex-col gap-1 p-4">
            <SectionHeading>Limits</SectionHeading>
            {modelLimits.map((limit) => (
              <p key={limit.id} className="text-sm leading-relaxed text-muted-foreground">
                {limit.caption}
              </p>
            ))}
          </section>
        </>
      )}
    </div>
  );
}

/** Free text that travels with the design. No figure reads it, and the board does not draw it. */
function EdgeNotesField({ edge }: { edge: Edge }) {
  const store = useDesignStore();
  const { text, setText } = useTextBuffer(edge.notes ?? "");

  const commit = (raw: string): void => {
    setText(raw);

    const notes = raw.trim();
    store
      .getState()
      .dispatch(
        { op: "patchEdge", edgeId: edge.id, patch: { notes: notes === "" ? undefined : notes } },
        notes === "" ? "cleared notes" : "edited notes",
        { coalesceKey: `notes:${edge.id}` },
      );
  };

  return (
    <section className="flex flex-col gap-2 p-4">
      <label className="flex flex-col gap-2">
        <SectionHeading as="span">Notes</SectionHeading>
        <Textarea
          value={text}
          rows={3}
          placeholder="Where a figure came from, what to check"
          onChange={(event) => {
            commit(event.target.value);
          }}
        />
      </label>
      <span className="text-xs text-muted-foreground-subtle">
        Saved with the design. The model does not read them.
      </span>
    </section>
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

const LABEL_ABOUT = [
  { name: "Label", help: "Shows beside this edge on the board. Empty shows nothing." },
];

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
  const inputId = useId();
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
    <SettingLine label="Label" htmlFor={inputId} about={LABEL_ABOUT}>
      <LineInput
        id={inputId}
        value={text}
        placeholder="none"
        onChange={(event) => {
          commit(event.target.value);
        }}
      />
    </SettingLine>
  );
}
