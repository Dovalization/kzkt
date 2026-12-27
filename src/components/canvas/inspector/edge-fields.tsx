"use client";

import { useId } from "react";

import { withoutEntries } from "kzkt/design/provenance";

import { Checkbox } from "@/components/ui/checkbox";
import { CutText } from "@/components/ui/cut-text";
import { PROVENANCE_ICON } from "@/components/ui/icons";
import { toPercent, toShare } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useDesignStore } from "../design-provider";
import { useTextBuffer } from "../use-text-buffer";
import { FieldSelect } from "./field-select";
import { isFromOutside, toFigureSource } from "./figure-source";
import { LineInput, SettingLine, toMarkedLabel, useLineDescription } from "./setting-line";

import type { ChosenSource, FigureSource } from "./figure-source";
import type { LineAbout } from "./setting-line";
import type { DesignStore } from "@/design/store";
import type { Edge } from "kzkt/design/design";
import type { RequestClass } from "kzkt/simulation/workload";
import type { ReactNode } from "react";

/**
 * One per request class number on an edge: what to call it, how to read it off the
 * edge, and what to do when it changes.
 *
 * `read` returning `""` renders the placeholder — which is how "no timeout"
 * stays reachable from the UI rather than only from the initial state.
 */
/** The number fields of an edge's request classes, in their order on screen. */
export type RequestClassFields = readonly RequestClassField[];

/** The edge field that holds a number, and so the unit that a class links or unlinks. */
export type LinkKey = "fanout" | "trafficShare" | "retry" | "timeoutMs";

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
  /** What the model does not count for this setting, at the foot of its help. */
  notCounted?: string;
  placeholder?: string;
  read: (requestClassId: string) => number | "";
  onValueChange: (requestClassId: string, raw: string) => void;
  /** The edge field that holds this number, and so the key of its source. */
  sourceKey: LinkKey;
  /** The mark of the input, where two numbers share one edge field. The field otherwise. */
  inputMark?: string;
  /** What the ⋯ menu's Default returns to. */
  defaultText: string;
  /** Whether this class's number is stated, rather than left at its default. */
  isStated: (requestClassId: string) => boolean;
  /** Returns this class's number to its default. */
  clear: (requestClassId: string) => void;
  /** What a source marks besides this number, with one class. The edge keeps one source per field. */
  oneClassNote?: string;
  /** The same, with several classes, where one source covers every class. */
  everyClassNote: string;
}

export interface EdgeBreakerFieldProps {
  edge: Edge;
}

export interface EdgeNetworkFieldProps {
  edge: Edge;
  /** The field's span on the grid of six. */
  columnClassName: string;
}

export interface EdgeFallbackFieldProps {
  edge: Edge;
}

interface RequestClassCellProps {
  field: RequestClassFields[number];
  requestClass: RequestClass;
  /** The input's id, which the line's label names. */
  id: string;
  /** Whether a control that covers this field has the pointer or the focus, as the retry link. */
  isHighlighted?: boolean;
}

export interface CarriesLineProps {
  options: readonly RequestClass[];
  isCarried: (requestClassId: string) => boolean;
  onCarriedChange: (requestClassId: string, isCarried: boolean) => void;
  /** What the panel beside the line says. */
  help: string;
}

interface CarriesBoxProps {
  requestClass: RequestClass;
  isCarried: boolean;
  onCarriedChange: (requestClassId: string, isCarried: boolean) => void;
}

/** What the panel beside a field's line says, and the source it offers. */
export const toFieldAbout = (
  store: DesignStore,
  edge: Edge,
  field: RequestClassField,
  requestClass: RequestClass,
  scopeNote: string | undefined,
): LineAbout => {
  const isStated = field.isStated(requestClass.id);
  const value = field.read(requestClass.id);
  const unitSuffix = field.unit === undefined || field.unit === "%" ? field.unit : ` ${field.unit}`;
  const figure = value === "" ? field.defaultText : `${String(value)}${unitSuffix ?? ""}`;
  return {
    name: field.label,
    figure,
    help: field.hint,
    note: field.notCounted,
    source: {
      source: toFigureSource(
        isStated ? true : undefined,
        edge.provenance?.[field.sourceKey]?.source,
      ),
      offered: isStated ? OFFERED_FOR_STATED : OFFERED_FOR_DEFAULT,
      defaultText: field.defaultText,
      onChoose: buildSourceChange({
        store,
        edge,
        sourceKey: field.sourceKey,
        label: field.label,
        clear: () => {
          field.clear(requestClass.id);
        },
      }),
      scopeNote,
    },
  };
};

/** The timeout of the edge that the inspector shows. */
export const TIMEOUT_FIELD = "[data-edge-field=timeoutMs]";

/** The network time of the edge that the inspector shows. */
export const NETWORK_FIELD = "[data-edge-field=networkMs]";

/** The retry budget of the edge that the inspector shows. */
export const RETRY_BUDGET_FIELD = "[data-edge-field=retryBudget]";

export function RequestClassCell({
  field,
  requestClass,
  id,
  isHighlighted = false,
}: RequestClassCellProps) {
  const { text, setText, resetText } = useTextBuffer(String(field.read(requestClass.id)));

  const handleChange = (raw: string): void => {
    setText(raw);
    field.onValueChange(requestClass.id, raw);
  };

  return (
    <LineInput
      id={id}
      data-edge-field={field.inputMark ?? field.sourceKey}
      type="number"
      className={cn("font-mono placeholder:font-sans", isHighlighted && "border-ring")}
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
  );
}

/** Which of a plain class's reads and writes this edge carries (A71). */
export function CarriesLine({ options, isCarried, onCarriedChange, help }: CarriesLineProps) {
  const about = [{ name: "Carries", help }];
  const boxes = options.map((requestClass) => {
    const isClassCarried = isCarried(requestClass.id);
    return (
      <CarriesBox
        key={requestClass.id}
        requestClass={requestClass}
        isCarried={isClassCarried}
        onCarriedChange={onCarriedChange}
      />
    );
  });
  return (
    <SettingLine label="Carries" about={about}>
      <div
        role="group"
        aria-label="Requests"
        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1"
      >
        {boxes}
      </div>
    </SettingLine>
  );
}

function CarriesBox({ requestClass, isCarried, onCarriedChange }: CarriesBoxProps) {
  const descriptionId = useLineDescription();
  return (
    <label className="flex min-w-0 items-center gap-1.5 text-sm">
      <Checkbox
        aria-describedby={descriptionId}
        checked={isCarried}
        onCheckedChange={(checked) => {
          onCarriedChange(requestClass.id, checked);
        }}
      />
      <CutText text={requestClass.label} className="min-w-0 truncate text-foreground" />
    </label>
  );
}

/** The mark before a field's unit, for a figure that came from outside the design. */
export const toSourceMark = (source: FigureSource | undefined): ReactNode => {
  if (source === undefined || !isFromOutside(source)) return undefined;
  const ProvenanceIcon = PROVENANCE_ICON[source];
  return <ProvenanceIcon aria-hidden className="size-3.5 text-muted-foreground-subtle" />;
};

interface EdgeSourceChoice {
  store: DesignStore;
  edge: Edge;
  /** The edge field whose source this is. */
  sourceKey: string;
  label: string;
  /** Returns the figure to its default. */
  clear: () => void;
}

/** Measured marks the field, Stated removes its mark, and Default clears its value. ADR-040 */
const buildSourceChange =
  ({ store, edge, sourceKey, label, clear }: EdgeSourceChoice) =>
  (source: ChosenSource): void => {
    const dispatchProvenance = (provenance: Edge["provenance"], historyLabel: string): void => {
      store
        .getState()
        .dispatch({ op: "patchEdge", edgeId: edge.id, patch: { provenance } }, historyLabel);
    };
    if (source === "measured") {
      const marked = { ...edge.provenance, [sourceKey]: { source } };
      dispatchProvenance(marked, `marked ${label} as measured`);
    } else if (source === "stated") {
      const unmarked = withoutEntries(edge.provenance, [sourceKey]);
      dispatchProvenance(unmarked, `removed the source of ${label}`);
    } else {
      clear();
    }
  };

const OFFERED_FOR_STATED: readonly ChosenSource[] = ["measured", "stated", "default"];
/** `Stated` has no meaning for a figure that the edge does not state. */
const OFFERED_FOR_DEFAULT: readonly ChosenSource[] = ["measured", "default"];

/**
 * The open share is the one figure of a breaker that the model reads. A breaker
 * that a file declares with a timing keeps it when the share is cleared.
 */
const BREAKER_LABEL = "Breaker open";
const BREAKER_HELP =
  "The share of the time that the breaker is open. Those calls fail at once and never reach the far end.";
const BREAKER_NOT_COUNTED = "Not counted: when it opens, and when it closes again.";

export function EdgeBreakerField({ edge }: EdgeBreakerFieldProps) {
  const store = useDesignStore();
  const inputId = useId();
  const breaker = edge.circuitBreaker;
  const shownPercent = breaker?.openShare === undefined ? "" : String(toPercent(breaker.openShare));
  const { text, setText, resetText } = useTextBuffer(shownPercent);

  const commit = (raw: string): void => {
    setText(raw);

    const openShare = raw === "" ? undefined : toShare(Number(raw));
    const isOutOfRange = openShare !== undefined && !(openShare >= 0 && openShare <= 1);
    if (isOutOfRange) return;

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

  const isStated = breaker?.openShare !== undefined;
  const source = toFigureSource(breaker?.openShare, edge.provenance?.circuitBreaker?.source);
  const offered = isStated ? OFFERED_FOR_STATED : OFFERED_FOR_DEFAULT;
  const changeSource = buildSourceChange({
    store,
    edge,
    sourceKey: "circuitBreaker",
    label: BREAKER_LABEL,
    clear: () => {
      commit("");
    },
  });

  const sourceMark = toSourceMark(source);
  const label = toMarkedLabel(BREAKER_LABEL, sourceMark);
  const about = [
    {
      name: BREAKER_LABEL,
      figure: shownPercent === "" ? "None" : `${shownPercent}%`,
      help: BREAKER_HELP,
      note: BREAKER_NOT_COUNTED,
      source: { source, offered, defaultText: "None", onChoose: changeSource },
    },
  ];

  return (
    <SettingLine
      label={label}
      htmlFor={inputId}
      about={about}
      labelPlacement="above"
      columnSpan={1}
    >
      <LineInput
        id={inputId}
        type="number"
        className="font-mono placeholder:font-sans"
        unit="%"
        min={0}
        max={100}
        step={1}
        placeholder="None"
        value={text}
        onChange={(event) => {
          commit(event.target.value);
        }}
        onBlur={resetText}
      />
    </SettingLine>
  );
}

const NETWORK_HELP =
  "Round trip to the far end, before it does any work. Spent inside the timeout, not added to it.";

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
export function EdgeNetworkField({ edge, columnClassName }: EdgeNetworkFieldProps) {
  const inputId = useId();
  const store = useDesignStore();
  const { text, setText, resetText } = useTextBuffer(
    edge.networkMs === undefined ? "" : String(edge.networkMs),
  );

  const commit = (raw: string): void => {
    setText(raw);

    const declared = raw === "" ? undefined : Number(raw);
    const isUnusable = declared !== undefined && (!Number.isFinite(declared) || declared < 0);
    if (isUnusable) return;

    store
      .getState()
      .dispatch(
        { op: "patchEdge", edgeId: edge.id, patch: { networkMs: declared } },
        declared === undefined ? "cleared network latency" : `set network latency ${declared}ms`,
        { coalesceKey: `networkMs:${edge.id}` },
      );
  };

  const isStated = edge.networkMs !== undefined;
  const source = toFigureSource(edge.networkMs, edge.provenance?.networkMs?.source);
  const offered = isStated ? OFFERED_FOR_STATED : OFFERED_FOR_DEFAULT;
  const changeSource = buildSourceChange({
    store,
    edge,
    sourceKey: "networkMs",
    label: "Network",
    clear: () => {
      commit("");
    },
  });

  const sourceMark = toSourceMark(source);
  const label = toMarkedLabel("Network", sourceMark);
  const about = [
    {
      name: "Network",
      figure: edge.networkMs === undefined ? "None" : `${String(edge.networkMs)} ms`,
      help: NETWORK_HELP,
      source: { source, offered, defaultText: "none (same rack)", onChoose: changeSource },
    },
  ];

  return (
    <SettingLine
      label={label}
      htmlFor={inputId}
      about={about}
      labelPlacement="above"
      columnClassName={columnClassName}
    >
      <LineInput
        id={inputId}
        data-edge-field="networkMs"
        type="number"
        className="font-mono placeholder:font-sans"
        min={0}
        step={1}
        placeholder="None"
        unit="ms"
        value={text}
        onChange={(event) => {
          commit(event.target.value);
        }}
        onBlur={resetText}
      />
    </SettingLine>
  );
}

const FALLBACK_OPTIONS = [
  { value: "none", label: "None", help: "A failure stays a failure." },
  {
    value: "stale-cache",
    label: "Stale cache",
    help: "A failure becomes a response with old data.",
  },
  {
    value: "default-value",
    label: "Default value",
    help: "A failure becomes a response with a default.",
  },
  {
    value: "fail",
    label: "Fail fast",
    help: "A failure comes at once, with no wait for the timeout.",
  },
] as const;

const FALLBACK_NOTE =
  "Not counted for stale cache and default value: how old the data is, and what a wrong default costs.";

const FALLBACK_HELP =
  "Stale cache and default value count a failed call as one with a response. The model does not judge how good that response is. Fail fast changes the wait, not the errors.";

export function EdgeFallbackField({ edge }: EdgeFallbackFieldProps) {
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

  const isStated = edge.fallback !== undefined;
  const source = toFigureSource(edge.fallback, edge.provenance?.fallback?.source);
  const offered = isStated ? OFFERED_FOR_STATED : OFFERED_FOR_DEFAULT;
  const changeSource = buildSourceChange({
    store,
    edge,
    sourceKey: "fallback",
    label: "Fallback",
    clear: () => {
      setFallback("none");
    },
  });

  const about = [
    {
      name: "Fallback",
      help: FALLBACK_HELP,
      source: { source, offered, defaultText: "None", onChoose: changeSource },
    },
  ];

  // A select is not labelable, so the field takes its name from `ariaLabel` and not the label.
  return (
    <SettingLine label="Fallback" about={about} labelPlacement="above" columnSpan={2}>
      <FieldSelect
        value={fallbackValue}
        options={FALLBACK_OPTIONS}
        onValueChange={setFallback}
        note={FALLBACK_NOTE}
        ariaLabel="Fallback"
      />
    </SettingLine>
  );
}
