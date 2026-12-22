"use client";

import { useId } from "react";

import { withoutEntries } from "kzkt/design/provenance";

import { Checkbox } from "@/components/ui/checkbox";
import { PROVENANCE_ICON } from "@/components/ui/icons";
import { toPercent, toShare } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useDesignStore } from "../design-provider";
import { useTextBuffer } from "../use-text-buffer";
import { FieldSelect } from "./field-select";
import { isFromOutside, toFigureSource } from "./figure-source";
import { LineInput, LinePart, SettingLine, useLineDescription } from "./setting-line";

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
  /** The edge field that holds this number, and so the key of its source. */
  sourceKey: "fanout" | "trafficShare" | "retry" | "timeoutMs";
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
}

export interface EdgeFallbackFieldProps {
  edge: Edge;
}

export interface RequestClassColumn {
  requestClass: RequestClass;
  /** False for a class the edge does not carry. Its column keeps its head and shows no fields. */
  hasFields: boolean;
}

export interface RequestClassLinesProps {
  edge: Edge;
  fields: readonly RequestClassField[];
  /** One for each class side by side. One column is a class's own block, named by its heading. */
  columns: readonly RequestClassColumn[];
  /** Whether the workload has only this class, so a mark covers only this edge's figure. */
  isOnlyClass: boolean;
}

interface RequestClassCellProps {
  edge: Edge;
  field: RequestClassField;
  requestClass: RequestClass;
  /** The input's id, which the line's label names. Absent where the field is named on its own. */
  id: string | undefined;
  /** The name of a field in a column, as "Timeout, Orders". */
  ariaLabel: string | undefined;
}

export interface CarriesLineProps {
  options: readonly RequestClass[];
  isCarried: (requestClassId: string) => boolean;
  onCarriedChange: (requestClassId: string, isCarried: boolean) => void;
  /** What the panel beside the line says. */
  help: string;
  /** Whether each box heads a column of fields below it. A column head has no line label. */
  isColumnHead: boolean;
}

interface CarriesBoxProps {
  requestClass: RequestClass;
  isCarried: boolean;
  onCarriedChange: (requestClassId: string, isCarried: boolean) => void;
  isColumnHead: boolean;
}

/** The number fields of every class, one line per setting, with a column for each class. */
export function RequestClassLines({ edge, fields, columns, isOnlyClass }: RequestClassLinesProps) {
  const store = useDesignStore();
  const lineId = useId();
  const isOneColumn = columns.length === 1;

  const toAbout = (field: RequestClassField, requestClass: RequestClass): LineAbout => {
    const isStated = field.isStated(requestClass.id);
    return {
      name: isOneColumn ? field.label : `${field.label}, ${requestClass.label}`,
      help: field.hint,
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
        scopeNote: isOnlyClass ? field.oneClassNote : field.everyClassNote,
      },
    };
  };

  return fields.map((field) => {
    const fieldId = `${lineId}-${field.sourceKey}-${field.label}`;
    const about = columns.map(({ requestClass }) => toAbout(field, requestClass));
    const htmlFor = isOneColumn ? { htmlFor: fieldId } : {};

    return (
      <SettingLine key={field.label} label={field.label} about={about} {...htmlFor}>
        {columns.map(({ requestClass, hasFields }, index) => (
          <LinePart key={requestClass.id} index={index}>
            {hasFields && (
              <RequestClassCell
                edge={edge}
                field={field}
                requestClass={requestClass}
                id={isOneColumn ? fieldId : undefined}
                ariaLabel={isOneColumn ? undefined : `${field.label}, ${requestClass.label}`}
              />
            )}
          </LinePart>
        ))}
      </SettingLine>
    );
  });
}

function RequestClassCell({ edge, field, requestClass, id, ariaLabel }: RequestClassCellProps) {
  const { text, setText, resetText } = useTextBuffer(String(field.read(requestClass.id)));
  const source = toFigureSource(
    field.isStated(requestClass.id) ? true : undefined,
    edge.provenance?.[field.sourceKey]?.source,
  );
  const mark = toSourceMark(source);

  const handleChange = (raw: string): void => {
    setText(raw);
    field.onValueChange(requestClass.id, raw);
  };

  return (
    <LineInput
      id={id}
      aria-label={ariaLabel}
      type="number"
      className="font-mono placeholder:font-sans"
      min={field.min}
      max={field.max}
      step={field.step ?? 1}
      unit={field.unit}
      mark={mark}
      placeholder={field.placeholder ?? ""}
      value={text}
      onChange={(event) => {
        handleChange(event.target.value);
      }}
      onBlur={resetText}
    />
  );
}

/**
 * Which request classes this edge carries. Over columns, each box heads its class's column, and a
 * long name is cut with its whole name in the tooltip and in the box's name.
 */
export function CarriesLine({
  options,
  isCarried,
  onCarriedChange,
  help,
  isColumnHead,
}: CarriesLineProps) {
  const about = [{ name: "Carries", help }];
  const boxes = options.map((requestClass) => {
    const isClassCarried = isCarried(requestClass.id);
    return (
      <CarriesBox
        key={requestClass.id}
        requestClass={requestClass}
        isCarried={isClassCarried}
        onCarriedChange={onCarriedChange}
        isColumnHead={isColumnHead}
      />
    );
  });
  const layout = isColumnHead ? "gap-2" : "flex-wrap gap-x-3 gap-y-1";

  return (
    <SettingLine label={isColumnHead ? "" : "Carries"} about={about}>
      <div
        role="group"
        aria-label="Request classes"
        className={cn("flex min-w-0 flex-1 items-center", layout)}
      >
        {boxes}
      </div>
    </SettingLine>
  );
}

function CarriesBox({ requestClass, isCarried, onCarriedChange, isColumnHead }: CarriesBoxProps) {
  const descriptionId = useLineDescription();
  return (
    <label
      title={requestClass.label}
      className={cn("flex min-w-0 items-center gap-1.5 text-sm", isColumnHead && "flex-1")}
    >
      <Checkbox
        aria-describedby={descriptionId}
        checked={isCarried}
        onCheckedChange={(checked) => {
          onCarriedChange(requestClass.id, checked);
        }}
      />
      <span className="min-w-0 truncate text-foreground">{requestClass.label}</span>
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
const BREAKER_LABEL = "Circuit breaker, open share";
const BREAKER_HELP =
  "Your estimate of how often it is open, as a percent. That share of calls fails at once and never reaches the far end. The model cannot trip or close a breaker.";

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
  const about = [
    {
      name: BREAKER_LABEL,
      help: BREAKER_HELP,
      source: { source, offered, defaultText: "no breaker", onChoose: changeSource },
    },
  ];

  return (
    <SettingLine label={BREAKER_LABEL} htmlFor={inputId} about={about}>
      <LineInput
        id={inputId}
        type="number"
        className="font-mono placeholder:font-sans"
        unit="%"
        mark={sourceMark}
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
export function EdgeNetworkField({ edge }: EdgeNetworkFieldProps) {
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
  const about = [
    {
      name: "Network",
      help: NETWORK_HELP,
      source: { source, offered, defaultText: "none (same rack)", onChoose: changeSource },
    },
  ];

  return (
    <SettingLine label="Network" htmlFor={inputId} about={about}>
      <LineInput
        id={inputId}
        type="number"
        className="font-mono placeholder:font-sans"
        min={0}
        step={1}
        placeholder="none"
        unit="ms"
        mark={sourceMark}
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
  { value: "none", label: "None" },
  { value: "stale-cache", label: "Stale cache" },
  { value: "default-value", label: "Default value" },
  { value: "fail", label: "Fail fast" },
] as const;

const FALLBACK_HELP =
  "Stale cache and default value count a failed call as answered. The model does not judge how good that answer is. Fail fast changes the wait, not the errors.";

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
    <SettingLine label="Fallback" about={about}>
      <FieldSelect
        value={fallbackValue}
        options={FALLBACK_OPTIONS}
        onValueChange={setFallback}
        ariaLabel="Fallback"
      />
    </SettingLine>
  );
}
