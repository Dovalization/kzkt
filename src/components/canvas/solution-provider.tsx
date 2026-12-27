"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";

import { solveWithRetryStorm } from "kzkt/simulation/solver";

import { useDesign } from "./design-provider";
import { useInteraction } from "./interaction-provider";
import { components, registryVersion, scenarios } from "./registry";
import { useSolveWorker } from "./use-solve-worker";

import type { Design } from "kzkt/design/design";
import type { Scenario } from "kzkt/scenario/scenario";
import type { SolveInput, SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";
import type { ReactNode } from "react";

/**
 * The scenario a design names, if it names one the registry still has.
 *
 * Exported for `tests/components/solution-provider.test.ts` only — `SolutionProvider`
 * below is the one production caller, which is exactly why this lives here
 * now rather than in the registry-loading module: resolving
 * one of the registry's documents against a specific design is this file's
 * question, not the registry-loading module's.
 */
export const scenarioById = (
  scenarios: ReadonlyMap<string, Scenario>,
  scenarioId: string | undefined,
): Scenario | undefined => (scenarioId === undefined ? undefined : scenarios.get(scenarioId));

/**
 * The workload `solve()` should actually use, given whichever scenario (if any) is already resolved.
 *
 * Live, not baked in: the scenario is a reference by id, resolved fresh every time. A scenario that gets
 * a number corrected reaches every design that ever answered it.
 *
 * Falls back to `storeWorkload` when there is no scenario (invariant 6). For a scenario-seeded design that
 * fallback is a snapshot of `scenario.workload` taken at pick time, so losing the live link degrades to
 * "the numbers stop updating" rather than "the traffic shape silently resets".
 */
export const workloadForSolve = (
  scenario: Scenario | undefined,
  storeWorkload: WorkloadInput,
): WorkloadInput => scenario?.workload ?? storeWorkload;

/**
 * The current answer, computed once and shared, in a context rather than a hook each consumer calls:
 * the board and the inspector both need it, and dragging the traffic slider changes it on every pointer
 * move.
 *
 * Subscribes to the whole design on purpose. Every command can change the numbers, so there is no
 * narrower slice to select.
 */
/**
 * The design is carried alongside the answer, not just consumed to produce it.
 *
 * Anything reading a solution has to reason about the design it came from —
 * `Derivation.contributors` names edge ids, `Finding.subjects` names node and
 * edge ids, and a rule matches on topology and solved state together. Handing
 * both out from one place means those readers cannot pair a fresh design with a
 * stale answer, and it keeps this the only whole-design subscriber in the
 * frame: a second one would be a second entry on `check-code-style.ts`'s
 * `WHOLE_DESIGN_SUBSCRIBERS`, and an exemption list is exactly where a rule
 * quietly stops meaning what it says.
 */
interface Solved {
  /** The whole pinned input, not just the design — see `useSolveInput`. */
  input: SolveInput;
  solution: SolveResult;
  /** The scenario `input.workload` came from, if it came from one — see `useScenario`. */
  scenario: Scenario | undefined;
}

const SolutionContext = createContext<Solved | null>(null);

const solveInline = (input: SolveInput, scenario: Scenario | undefined): Solved => ({
  input,
  solution: solveWithRetryStorm(input, { components }),
  scenario,
});

interface SolutionProviderProps {
  children: ReactNode;
}

export function SolutionProvider({ children }: SolutionProviderProps) {
  const design = useDesign((state) => state.design);
  const storeWorkload = useDesign((state) => state.workload);
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  // A scenario's own workload wins over the store's when the design names one.
  // The traffic slider still multiplies whichever is in effect; a scenario
  // fixes the SHAPE of the load, not the slider.
  //
  // Resolved once, here, rather than by every reader that wants to know
  // whether a scenario is active — `scenarioById` is a single `Map.get`, but
  // "ask the provider" (`useScenario`, below) is the one path, not one of
  // several a reader has to choose correctly between. Even `commit-log.tsx`,
  // which solves N *historical* designs rather than this one: `scenarioId` is
  // invariant across a document's history (no command touches it), so this
  // design's resolved workload is already correct for every one of them — see
  // the comment there.
  const scenario = scenarioById(scenarios, design.scenarioId);
  const workload = workloadForSolve(scenario, storeWorkload);

  const input = useMemo<SolveInput>(
    () => ({ design, workload, registryVersion, trafficFactor }),
    [design, workload, trafficFactor],
  );

  const { isInline, latest, ask } = useSolveWorker(true);

  // Inline wherever there is no Worker — and again if the Worker fails.
  const inline = useMemo(
    () => (isInline ? solveInline(input, scenario) : undefined),
    [isInline, input, scenario],
  );

  // The Worker's first answer, computed here so the first render has one and
  // it is the markup the server produced. The effect below skips it: the
  // Worker has nothing to add.
  const [seed] = useState(() => (isInline ? undefined : solveInline(input, scenario)));
  const seededInput = useRef(input);

  useEffect(() => {
    if (input !== seededInput.current) ask({ kind: "solve", input });
  }, [ask, input]);

  // A reply paired with what asked for it, so no reader can pair a fresh
  // design with a stale answer. The scenario is the one that design names —
  // the same lookup `scenario` above is.
  const arrived = useMemo<Solved | undefined>(
    () =>
      latest?.asked.kind === "solve" && latest.answer.kind === "solve"
        ? {
            input: latest.asked.input,
            solution: latest.answer.result,
            scenario: scenarioById(scenarios, latest.asked.input.design.scenarioId),
          }
        : undefined,
    [latest],
  );

  const solved = inline ?? arrived ?? seed;
  if (!solved) throw new Error("SolutionProvider has neither an inline nor an arrived answer");

  return <SolutionContext value={solved}>{children}</SolutionContext>;
}

const useSolved = (): Solved => {
  const solved = useContext(SolutionContext);
  if (!solved) throw new Error("useSolution must be called inside <SolutionProvider>");
  return solved;
};

export const useSolution = (): SolveResult => useSolved().solution;

/** The design this answer was computed from — see `Solved` above. */
export const useSolvedDesign = (): Design => useSolved().input.design;

/**
 * The scenario the current design answers, if it answers one.
 *
 * The one path to this fact, rather than each reader calling `scenarioById`
 * on `design.scenarioId` itself — that read is cheap enough that duplicating
 * it costs nothing at runtime, but it is a second place that has to agree
 * with `useSolveInput().workload` about whether a scenario is active, and
 * "two places agreeing" is exactly the shape of bug this session already hit
 * once over `workload` specifically.
 */
export const useScenario = (): Scenario | undefined => useSolved().scenario;

/**
 * Every pinned input, for asking a second question of the same design.
 *
 * A counterfactual has to solve the SAME workload, traffic factor and registry
 * version as the answer it is compared against, or the delta reports the
 * difference between two questions rather than the consequence of one change.
 * Re-deriving those from the stores separately is how that goes wrong quietly.
 */
export const useSolveInput = (): SolveInput => useSolved().input;
