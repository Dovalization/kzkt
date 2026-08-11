"use client";

import { createContext, useContext, useMemo } from "react";

import { solve } from "@/simulation/solver";

import { useDesign } from "./design-provider";
import { useInteraction } from "./interaction-provider";
import { useRegistry } from "./registry-provider";

import type { Design } from "@/design/design";
import type { Scenario } from "@/scenario/scenario";
import type { SolveInput, SolveResult } from "@/simulation/output";
import type { WorkloadSpec } from "@/simulation/workload";
import type { ReactNode } from "react";

/**
 * The scenario a design names, if it names one the registry still has.
 *
 * Exported for `tests/solution-provider.test.ts` only — `SolutionProvider`
 * below is the one production caller, which is exactly why this lives here
 * now rather than in the registry-loading module: resolving
 * one of the registry's documents against a specific design is this file's
 * question, not the registry-loading module's.
 */
export const scenarioFor = (
  scenarios: ReadonlyMap<string, Scenario>,
  scenarioId: string | undefined,
): Scenario | undefined => (scenarioId === undefined ? undefined : scenarios.get(scenarioId));

/**
 * The workload `solve()` should actually use, given whichever scenario (if
 * any) is already resolved.
 *
 * Takes `scenario` rather than a `Design`, so `SolutionProvider` — which
 * needs one resolved for `useScenario()` anyway — is not paying for a
 * second `scenarioFor` lookup just to ask this question too. Live, not
 * baked in — the same reference-by-id `ComponentDef` and `Rule` already
 * get, resolved fresh every time rather than copied once into the design. A
 * scenario that gets a number corrected reaches every design that ever
 * answered it, the same way fixing a component's `rpsPerReplica` does.
 *
 * Falls back to `storeWorkload` when there is no scenario — invariant 6, a
 * stale reference lowers confidence, never availability. For a
 * scenario-seeded design that fallback is a snapshot of `scenario.workload`
 * taken at pick time, not the generic default, so losing the live link
 * degrades to "the numbers stop updating" rather than "the traffic shape
 * silently resets."
 */
export const workloadForSolve = (
  scenario: Scenario | undefined,
  storeWorkload: WorkloadSpec,
): WorkloadSpec => scenario?.workload ?? storeWorkload;

/**
 * The current answer, computed once and shared.
 *
 * `solve` is pure, which is what makes `useMemo` sound here rather than a
 * gamble: same design, same workload, same traffic, same result — so the only
 * thing memoisation can get wrong is running more often than it needs to.
 *
 * A context rather than a hook each consumer calls, because purity makes a
 * second call correct but not free. The board and the inspector both need the
 * answer, and dragging the traffic slider changes it on every pointer move —
 * two full graph walks per frame, for two views of one number.
 *
 * Subscribes to the whole design on purpose. Every command can change the
 * numbers, so there is no narrower slice to select; this is the one consumer
 * for which "the document changed" is exactly the question.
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

interface SolutionProviderProps {
  children: ReactNode;
}

export function SolutionProvider({ children }: SolutionProviderProps) {
  const { components, scenarios, version: registryVersion } = useRegistry();
  const design = useDesign((state) => state.design);
  const storeWorkload = useDesign((state) => state.workload);
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  // A scenario's own workload wins over the store's when the design names one.
  // The traffic slider still multiplies whichever is in effect; a scenario
  // pins the SHAPE of the load, not the slider.
  //
  // Resolved once, here, rather than by every reader that wants to know
  // whether a scenario is active — `scenarioFor` is a single `Map.get`, but
  // "ask the provider" (`useScenario`, below) is the one path, not one of
  // several a reader has to choose correctly between. Even `history-timeline.tsx`,
  // which solves N *historical* designs rather than this one: `scenarioId` is
  // invariant across a document's history (no command touches it), so this
  // design's resolved workload is already correct for every one of them — see
  // the comment there.
  const scenario = scenarioFor(scenarios, design.scenarioId);
  const workload = workloadForSolve(scenario, storeWorkload);

  const solved = useMemo(() => {
    const input: SolveInput = {
      design,
      workload,
      registryVersion,
      trafficFactor,
    };
    return { input, solution: solve(input, { components }), scenario };
  }, [design, workload, trafficFactor, scenario, components, registryVersion]);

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
 * The one path to this fact, rather than each reader calling `scenarioFor`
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
