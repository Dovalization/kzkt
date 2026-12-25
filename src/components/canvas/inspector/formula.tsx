"use client";

import { formatRps } from "kzkt/simulation/figure-format";

import { PanelCardBody, PanelCardSection } from "@/components/ui/panel";

import { useSolution, useSolveInput } from "../solution-provider";
import { SubjectLink } from "../subject-link";
import { toTermSoftTier } from "./confidence-mark";
import { buildNumbersLine, toEquationSide } from "./formula-numbers";
import { toTermTitle, toTermWords, toWrappableEquation } from "./term-titles";

import type { ResultUnit } from "./formula-numbers";
import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Derivation, SolveResult } from "kzkt/simulation/output";

type Contributor = NonNullable<Derivation["contributors"]>[number];

interface FormulaBlockProps {
  derivation: Derivation;
  /** What `result` is a figure of: the utilisation fraction, or a rate. */
  resultUnit: ResultUnit;
}

interface WhereItCameFromProps {
  derivation: Derivation;
  /** Called after a press has selected an edge, so the popover that holds this can close. */
  onSelectEdge?: (() => void) | undefined;
}

interface WordsPart {
  text: string;
  isWord: boolean;
}

interface ClassContribution {
  requestClassId: string;
  rps: number;
}

interface EdgeContribution {
  edgeId: string;
  /** What the edge sent, with its retries. */
  rps: number;
  retriesRps: number;
  sharePct: number;
  /** The classes that crossed it, when it carried more than one. */
  byClass: ClassContribution[];
}

/** Under a hundredth of what an edge sent, its retries are not worth a line. */
const SMALLEST_SHOWN_RETRIES = 0.01;

/**
 * One entry per edge, largest first, with the classes that crossed it.
 *
 * A contributor counts the calls before their retries, and the node is offered the calls with them.
 * So the rate comes from what the edge sent, and the shares are shares of what the node is offered.
 */
const buildEdgeContributions = (
  contributors: readonly Contributor[],
  edges: SolveResult["edges"],
): EdgeContribution[] => {
  const grouped = new Map<string, Omit<EdgeContribution, "sharePct">>();
  contributors.forEach(({ edgeId, requestClassId, rps }) => {
    const entry = grouped.get(edgeId) ?? { edgeId, rps: 0, retriesRps: 0, byClass: [] };
    const ofClass = edges[edgeId]?.byRequestClass?.[requestClassId ?? ""];
    const sentRps = ofClass?.attemptedRps ?? rps;
    entry.rps += sentRps;
    entry.retriesRps += sentRps - rps;
    if (requestClassId !== undefined) entry.byClass.push({ requestClassId, rps: sentRps });
    grouped.set(edgeId, entry);
  });

  const entries = [...grouped.values()];
  const totalRps = entries.reduce((sum, entry) => sum + entry.rps, 0);
  return entries
    .map((entry) => ({ ...entry, sharePct: totalRps > 0 ? (entry.rps / totalRps) * 100 : 0 }))
    .sort((first, second) => second.rps - first.rps);
};

const NO_BREAK_SPACE = "\u00a0";

/** The side of the equation as words and symbols: a term's name in words, and the rest as it is. */
const toWordsParts = (side: string): WordsPart[] =>
  side
    .split(/([A-Za-z]+)/)
    .filter((text) => text !== "")
    .map((text) => {
      const isTerm = toTermTitle(text) !== text;
      if (!isTerm) return { text, isWord: false };
      return { text: toTermWords(text).replaceAll(" ", NO_BREAK_SPACE), isWord: true };
    });

const toNameList = (names: readonly string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

const toSentenceStart = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The words that say which terms rest on a soft figure, for the panel's footer: "Capacity per
 * replica is a rule of thumb: good for comparing designs, not for sizing one."
 */
export const buildFormulaCaveat = (
  derivation: Derivation,
  component: ComponentDefinition,
  statedParams: NodeInstance["params"] | undefined,
): string | undefined => {
  const listNamesAt = (tier: string) =>
    derivation.terms
      .filter((term) => toTermSoftTier(component, term.label, statedParams)?.label === tier)
      .map((term) => toTermWords(term.label));
  const guesses = listNamesAt("rule of thumb");
  const estimates = listNamesAt("estimate");

  const sentences = [
    guesses.length === 1 &&
      `${toNameList(guesses)} is a rule of thumb: good for comparing designs, not for sizing one.`,
    guesses.length > 1 &&
      `${toNameList(guesses)} are rules of thumb: good for comparing designs, not for sizing one.`,
    estimates.length === 1 &&
      `${toNameList(estimates)} is an estimate: measure it before you rely on it.`,
    estimates.length > 1 &&
      `${toNameList(estimates)} are estimates: measure them before you rely on them.`,
  ].filter((sentence): sentence is string => typeof sentence === "string");

  return sentences.length === 0 ? undefined : sentences.map(toSentenceStart).join(" ");
};

/**
 * The solver's working, which is the answer to "why is this figure what it is": the formula in
 * words, and under it the same with the figures and the result. The equation is shown and never
 * evaluated for its answer: the result is the solver's, and the figures are rounded to give it.
 */
export function FormulaBlock({ derivation, resultUnit }: FormulaBlockProps) {
  const parts = toWordsParts(toWrappableEquation(toEquationSide(derivation.equation)));
  const numbers = buildNumbersLine(derivation, resultUnit);
  // The sign and the result hold together, so a line breaks before "=" and never after it.
  const [figures, result] = numbers?.split(" = ") ?? [];

  return (
    <div data-slot="formula-block" className="flex flex-col gap-1 font-mono text-sm leading-6">
      <p className="text-foreground">
        {parts.map((part, index) =>
          part.isWord ? (
            <span key={index} className="font-sans text-muted-foreground">
              {part.text}
            </span>
          ) : (
            <span key={index}>{part.text}</span>
          ),
        )}
      </p>
      {figures && result && (
        <p className="text-foreground tabular-nums">
          {toWrappableEquation(figures)} <span className="whitespace-nowrap">= {result}</span>
        </p>
      )}
    </div>
  );
}

/** Each edge that brought the traffic, largest first, with its share and its retries. */
export function WhereItCameFrom({ derivation, onSelectEdge }: WhereItCameFromProps) {
  const { workload } = useSolveInput();
  const requestClassLabels = new Map(
    workload.requestClasses.map((requestClass) => [requestClass.id, requestClass.label]),
  );
  const { edges } = useSolution();
  const edgeContributions = buildEdgeContributions(derivation.contributors ?? [], edges);
  if (edgeContributions.length === 0) return null;

  return (
    <PanelCardBody data-slot="where-it-came-from" className="border-t border-border">
      <PanelCardSection heading="Where it came from" className="gap-1">
        {edgeContributions.map((edge) => (
          <div key={edge.edgeId} className="flex flex-col gap-0.5 py-0.5">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-sm">
                <SubjectLink
                  subject={{ kind: "edge", edgeId: edge.edgeId }}
                  {...(onSelectEdge && { onSelect: onSelectEdge })}
                />
              </span>
              <span className="shrink-0 font-mono text-sm whitespace-nowrap">
                {formatRps(edge.rps)} rps · {Math.round(edge.sharePct)}%
              </span>
            </span>
            {edge.byClass.length > 1 && (
              <span className="text-xs text-muted-foreground-subtle">
                {edge.byClass
                  .map(
                    (contributor) =>
                      `${requestClassLabels.get(contributor.requestClassId) ?? contributor.requestClassId} ${formatRps(contributor.rps)} rps`,
                  )
                  .join(" · ")}
              </span>
            )}
            {edge.retriesRps >= edge.rps * SMALLEST_SHOWN_RETRIES && (
              <span className="text-xs text-muted-foreground-subtle">
                {formatRps(edge.retriesRps)} rps are retries
              </span>
            )}
          </div>
        ))}
      </PanelCardSection>
    </PanelCardBody>
  );
}
