"use client";

import { createContext, useContext, useMemo } from "react";

import { solve } from "@/engine/solver";
import { CLIENT_REGISTRY as REGISTRY, REGISTRY_VERSION } from "@/lib/registry";

import { useInteraction } from "./interaction-provider";
import { useScene } from "./scene-provider";

import type { Scene, SolveInput, SolveResult } from "@/engine/schema";
import type { ReactNode } from "react";

/**
 * The current answer, computed once and shared.
 *
 * `solve` is pure, which is what makes `useMemo` sound here rather than a
 * gamble: same scene, same workload, same traffic, same result — so the only
 * thing memoisation can get wrong is running more often than it needs to.
 *
 * A context rather than a hook each consumer calls, because purity makes a
 * second call correct but not free. The board and the inspector both need the
 * answer, and dragging the traffic slider changes it on every pointer move —
 * two full graph walks per frame, for two views of one number.
 *
 * Subscribes to the whole scene on purpose. Every command can change the
 * numbers, so there is no narrower slice to select; this is the one consumer
 * for which "the document changed" is exactly the question.
 */
/**
 * The scene is carried alongside the answer, not just consumed to produce it.
 *
 * Anything reading a solution has to reason about the scene it came from —
 * `Derivation.contributors` names edge ids, `Finding.subjects` names node and
 * edge ids, and a rule matches on topology and solved state together. Handing
 * both out from one place means those readers cannot pair a fresh scene with a
 * stale answer, and it keeps this the only whole-scene subscriber in the
 * chrome: a second one would be a second entry on `check-code-style.ts`'s
 * `WHOLE_SCENE_SUBSCRIBERS`, and an exemption list is exactly where a rule
 * quietly stops meaning what it says.
 */
interface Solved {
  /** The whole pinned input, not just the scene — see `useSolveInput`. */
  input: SolveInput;
  solution: SolveResult;
}

const SolutionContext = createContext<Solved | null>(null);

interface SolutionProviderProps {
  children: ReactNode;
}

export function SolutionProvider({ children }: SolutionProviderProps) {
  const scene = useScene((state) => state.scene);
  const workload = useScene((state) => state.workload);
  const trafficFactor = useInteraction((state) => state.trafficFactor);

  const solved = useMemo(() => {
    const input: SolveInput = {
      scene,
      workload,
      registryVersion: REGISTRY_VERSION,
      trafficFactor,
    };
    return { input, solution: solve(input, { components: REGISTRY }) };
  }, [scene, workload, trafficFactor]);

  return <SolutionContext value={solved}>{children}</SolutionContext>;
}

const useSolved = (): Solved => {
  const solved = useContext(SolutionContext);
  if (!solved) throw new Error("useSolution must be called inside <SolutionProvider>");
  return solved;
};

export const useSolution = (): SolveResult => useSolved().solution;

/** The scene this answer was computed from — see `Solved` above. */
export const useSolvedScene = (): Scene => useSolved().input.scene;

/**
 * Every pinned input, for asking a second question of the same design.
 *
 * A counterfactual has to solve the SAME workload, traffic factor and registry
 * version as the answer it is compared against, or the delta reports the
 * difference between two questions rather than the consequence of one change.
 * Re-deriving those from the stores separately is how that goes wrong quietly.
 */
export const useSolveInput = (): SolveInput => useSolved().input;
