"use client";

import { createContext, useContext, useMemo } from "react";

import { shouldWithholdFindings } from "@/scenario/findings-gate";
import { ruleContext } from "@/simulation/rules/context";
import { collectFindings } from "@/simulation/rules/findings-pipeline";

import { useAttempts } from "./attempt-provider";
import { useRegistry } from "./registry-provider";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";

import type { Finding } from "@/simulation/output";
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
 * Memoised on `(design, solution)`. Both are needed — the solution for solved
 * state, the design for topology and params — and the solution already changes
 * whenever the design does, so this recomputes exactly as often as it must.
 */
const FindingsContext = createContext<Finding[] | null>(null);

interface FindingsProviderProps {
  children: ReactNode;
}

export function FindingsProvider({ children }: FindingsProviderProps) {
  const { components, rules } = useRegistry();
  const design = useSolvedDesign();
  const solution = useSolution();
  // For `carriesKind` — which segments are writes. The RESOLVED workload —
  // `useSolveInput().workload` — so a scenario-seeded design's rules key off
  // the same segments solve() actually ran, not whatever the store's own
  // workload happens to hold underneath it. The solution already moves when
  // the resolved workload does, so this adds no recompute the memo did not do.
  const { workload } = useSolveInput();

  /**
   * The gate, and it is here so that it is only here. The board's marks, the
   * bar's badge and both tooltips all read this one context, so withholding at
   * the source means they go quiet together and none of them learns that a
   * withheld mode exists — they receive an empty list and behave exactly as
   * they already do for a design with nothing wrong with it.
   *
   * Here rather than inside `collectFindings`, which would be one fewer branch
   * and the wrong layer. That function answers what a ruleset says about a
   * design, which is a fact about the two of them; whether the reader has
   * earned it yet is a question about a screen. Pushing it down would also make
   * the evaluator lie to its other callers — `tests/rule-corpus.test.ts` and
   * the checks that validated the scenario starters both evaluate rules against
   * designs, and one of them handed a scenario would get silence from a
   * function whose name promises otherwise.
   */
  const { isRevealed } = useAttempts();

  const findings = useMemo(
    () =>
      shouldWithholdFindings(design, isRevealed)
        ? []
        : collectFindings(rules, ruleContext(design, solution, components, workload)),
    [design, solution, workload, isRevealed, components, rules],
  );

  return <FindingsContext value={findings}>{children}</FindingsContext>;
}

export function useFindings(): Finding[] {
  const findings = useContext(FindingsContext);
  if (!findings) throw new Error("useFindings must be called inside <FindingsProvider>");
  return findings;
}
