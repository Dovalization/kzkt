"use client";

import { createContext, useContext, useMemo } from "react";

import { shouldWithholdFindings } from "kzkt/scenario/findings-gate";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";

import { useAttempts } from "./attempt-provider";
import { components, rules } from "./registry";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";

import type { Finding } from "kzkt/simulation/output";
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

/**
 * Whether the list is empty because nothing fired, or because the gate is shut.
 *
 * **Withholding erases the difference, and something downstream has to be able
 * to tell.** The gate hands every surface `[]`, which is right for the marks —
 * a disc that is not drawn says nothing false. It is wrong for a surface that
 * puts the absence into WORDS: the issues panel read an empty list as "no rule
 * fired against this design", which a user at 318% utilisation would take as
 * evidence the ruleset is weak. Exactly backwards, in the one place the
 * exercise is trying to teach the opposite.
 *
 * A second context rather than a richer `useFindings`, because six callers want
 * the list and one wants this.
 */
const WithheldContext = createContext(false);

interface FindingsProviderProps {
  children: ReactNode;
}

export function FindingsProvider({ children }: FindingsProviderProps) {
  const design = useSolvedDesign();
  const solution = useSolution();
  // For `carriesKind` — which request classes are writes. The RESOLVED workload —
  // `useSolveInput().workload` — so a scenario-seeded design's rules key off
  // the same request classes solve() actually ran, not whatever the store's own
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
   * design, which is a fact about the two of them; whether the user has
   * earned it yet is a question about a screen. Pushing it down would also make
   * the evaluator lie to its other callers — `tests/rule-corpus.test.ts` and
   * the checks that validated the scenario starters both evaluate rules against
   * designs, and one of them handed a scenario would get silence from a
   * function whose name promises otherwise.
   */
  const { isRevealed } = useAttempts();

  const isWithheld = shouldWithholdFindings(design, isRevealed);

  const findings = useMemo(
    () =>
      isWithheld
        ? []
        : collectFindings(rules, buildRuleContext(design, solution, components, workload)),
    [design, solution, workload, isWithheld],
  );

  return (
    <WithheldContext value={isWithheld}>
      <FindingsContext value={findings}>{children}</FindingsContext>
    </WithheldContext>
  );
}

export function useFindings(): Finding[] {
  const findings = useContext(FindingsContext);
  if (!findings) throw new Error("useFindings must be called inside <FindingsProvider>");
  return findings;
}

/** Whether an empty findings list means "withheld" rather than "nothing fired". */
export const useFindingsWithheld = (): boolean => useContext(WithheldContext);
