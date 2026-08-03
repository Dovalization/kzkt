"use client";

import { createContext, useContext, useMemo } from "react";

import { ruleContext } from "@/engine/rules/context";
import { collectFindings } from "@/engine/rules/evaluate";
import { CLIENT_REGISTRY as REGISTRY, CLIENT_RULES as RULES } from "@/lib/registry";

import { useScene } from "./scene-provider";
import { useSolution, useSolvedScene } from "./solution-provider";

import type { Finding } from "@/engine/schema";
import type { ReactNode } from "react";

/**
 * Everything the surface has to say, ranked — the solver's findings and the
 * registry's, merged through one comparator.
 *
 * A provider of its own rather than a wider `SolutionProvider`, because the two
 * are separate mechanisms and the engine says so: `solve()` reports facts about
 * an iteration, rules make claims about a design, and `SolveResult.findings`
 * stays solver-only. Folding rules into the solution provider would put a
 * contributor's YAML behind a name that promises the solver's answer.
 *
 * Nested inside it, because rules read the solution and never feed it. That
 * direction is the whole boundary: a rule can observe that a store is at 320%
 * and it cannot make it 321%.
 *
 * Memoised on `(scene, solution)`. Both are needed — the solution for solved
 * state, the scene for topology and params — and the solution already changes
 * whenever the scene does, so this recomputes exactly as often as it must.
 */
const FindingsContext = createContext<Finding[] | null>(null);

interface FindingsProviderProps {
  children: ReactNode;
}

export function FindingsProvider({ children }: FindingsProviderProps) {
  const scene = useSolvedScene();
  const solution = useSolution();
  // For `carriesKind` — which classes are writes. The solution already moves
  // when the workload does, so this adds no recompute the memo did not do.
  const workload = useScene((state) => state.workload);

  const findings = useMemo(
    () => collectFindings(RULES, ruleContext(scene, solution, REGISTRY, workload)),
    [scene, solution, workload],
  );

  return <FindingsContext value={findings}>{children}</FindingsContext>;
}

export function useFindings(): Finding[] {
  const findings = useContext(FindingsContext);
  if (!findings) throw new Error("useFindings must be called inside <FindingsProvider>");
  return findings;
}
