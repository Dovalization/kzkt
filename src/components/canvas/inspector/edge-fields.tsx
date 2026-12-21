"use client";

import { useId } from "react";

import { withoutEntries } from "kzkt/design/provenance";

import { Input } from "@/components/ui/input";
import { SectionHeading } from "@/components/ui/section-heading";
import { toPercent, toShare } from "@/shared/lib/format";
import { splitFirstSentence } from "@/shared/lib/sentences";

import { useDesignStore } from "../design-provider";
import { useTextBuffer } from "../use-text-buffer";
import { FieldSelect } from "./field-select";
import { toFigureSource } from "./figure-source";
import { SourcedField } from "./sourced-field";

import type { ChosenSource } from "./figure-source";
import type { DesignStore } from "@/design/store";
import type { Edge } from "kzkt/design/design";
import type { RequestClass } from "kzkt/simulation/workload";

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

interface RequestClassFieldProps {
  edge: Edge;
  field: RequestClassField;
  requestClass: RequestClass;
  /** What the ⋯ says that a mark covers. */
  scopeNote: string | undefined;
  /** Absent where an earlier block already showed this field's help line. */
  helpLine: string | undefined;
}

export interface RequestClassFieldsProps {
  edge: Edge;
  fields: readonly RequestClassField[];
  requestClass: RequestClass;
  /** The class, its kind and its rate. Absent with one class, which the readings already describe. */
  heading: string | undefined;
  /** The help lines show in the first block only, so each shows once. */
  showsHelp: boolean;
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

/** One class's fields, under a heading that names the class when the edge carries several. */
export function RequestClassFields({
  edge,
  fields,
  requestClass,
  heading,
  showsHelp,
}: RequestClassFieldsProps) {
  const headingId = useId();
  const sectionLabel = heading === undefined ? {} : { "aria-labelledby": headingId };

  return (
    <section className="flex flex-col gap-3 p-4" {...sectionLabel}>
      {heading !== undefined && <SectionHeading id={headingId}>{heading}</SectionHeading>}
      {fields.map((field) => (
        <RequestClassField
          key={field.label}
          edge={edge}
          field={field}
          requestClass={requestClass}
          scopeNote={heading === undefined ? field.oneClassNote : field.everyClassNote}
          helpLine={showsHelp ? field.hint : undefined}
        />
      ))}
    </section>
  );
}

function RequestClassField({
  edge,
  field,
  requestClass,
  scopeNote,
  helpLine,
}: RequestClassFieldProps) {
  const store = useDesignStore();
  const inputId = useId();
  const { text, setText, resetText } = useTextBuffer(String(field.read(requestClass.id)));
  const isStated = field.isStated(requestClass.id);
  const source = toFigureSource(
    isStated ? true : undefined,
    edge.provenance?.[field.sourceKey]?.source,
  );
  const offered = isStated ? OFFERED_FOR_STATED : OFFERED_FOR_DEFAULT;
  const changeSource = buildSourceChange({
    store,
    edge,
    sourceKey: field.sourceKey,
    label: field.label,
    clear: () => {
      field.clear(requestClass.id);
    },
  });

  const handleChange = (raw: string): void => {
    setText(raw);
    field.onValueChange(requestClass.id, raw);
  };

  return (
    <SourcedField
      id={inputId}
      label={field.label}
      help={field.hint}
      helpLine={helpLine}
      source={source}
      offered={offered}
      defaultText={field.defaultText}
      onSourceChange={changeSource}
      scopeNote={scopeNote}
    >
      <Input
        id={inputId}
        type="number"
        className="font-mono placeholder:font-sans"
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
    </SourcedField>
  );
}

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
const BREAKER_HELP_LINE = splitFirstSentence(BREAKER_HELP).first;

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

  return (
    <SourcedField
      id={inputId}
      label={BREAKER_LABEL}
      help={BREAKER_HELP}
      helpLine={BREAKER_HELP_LINE}
      source={source}
      offered={offered}
      defaultText="no breaker"
      onSourceChange={changeSource}
    >
      <Input
        id={inputId}
        type="number"
        className="font-mono placeholder:font-sans"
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
    </SourcedField>
  );
}

const NETWORK_HELP =
  "Round trip to the far end, before it does any work. Spent inside the timeout, not added to it.";
const NETWORK_HELP_LINE = splitFirstSentence(NETWORK_HELP).first;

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

  return (
    <SourcedField
      id={inputId}
      label="Network"
      help={NETWORK_HELP}
      helpLine={NETWORK_HELP_LINE}
      source={source}
      offered={offered}
      defaultText="none (same rack)"
      onSourceChange={changeSource}
    >
      <Input
        id={inputId}
        type="number"
        className="font-mono placeholder:font-sans"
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
    </SourcedField>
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
const FALLBACK_HELP_LINE = splitFirstSentence(FALLBACK_HELP).first;

export function EdgeFallbackField({ edge }: EdgeFallbackFieldProps) {
  const store = useDesignStore();
  const selectId = useId();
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

  // A select is not labelable, so the field takes its name from `ariaLabel` and not the label.
  return (
    <SourcedField
      id={selectId}
      label="Fallback"
      help={FALLBACK_HELP}
      helpLine={FALLBACK_HELP_LINE}
      source={source}
      offered={offered}
      defaultText="None"
      onSourceChange={changeSource}
    >
      <FieldSelect
        value={fallbackValue}
        options={FALLBACK_OPTIONS}
        onValueChange={setFallback}
        ariaLabel="Fallback"
      />
    </SourcedField>
  );
}
