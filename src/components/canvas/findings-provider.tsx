"use client";

import { createContext, useContext, useMemo } from "react";

import { shouldWithholdFindings } from "kzkt/scenario/findings-gate";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";

import { useAttempts } from "./attempt-provider";
import { useRepositoryBinding } from "./design-provider";
import { type IgnoreList, NO_IGNORE_LIST, readIgnoreList } from "./read-ignore-list";
import { components, rules } from "./registry";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { useRefusingWithoutCaches } from "./use-refusing-without-caches";

import type { Finding } from "kzkt/simulation/output";
import type { ReactNode } from "react";

/**
 * Everything the surface has to say, ranked: the solver's findings and the registry's, merged through
 * one comparator.
 *
 * A provider of its own, because `solve()` reports facts about an iteration, rules make claims about a
 * design, and `SolveResult.findings` stays solver-only. Nested inside the solution provider, because
 * rules read the solution and never feed it.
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

/** The issues that the project switches off. They are in no count and on no mark. */
export interface IgnoredIssues extends IgnoreList {
  findings: readonly Finding[];
}

const IgnoredContext = createContext<IgnoredIssues>({ ...NO_IGNORE_LIST, findings: [] });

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
  const input = useSolveInput();
  const { workload } = input;

  /**
   * The gate, and it is here so that it is only here: the board's marks, the bar's badge and both
   * tooltips read this one context, so withholding at the source makes them go quiet together.
   *
   * Not inside `collectFindings`, which answers what a ruleset says about a design and has other callers
   * (`tests/simulation/rule-corpus.test.ts` and the checks of the scenario starters) that need the rules to speak.
   */
  const { isRevealed } = useAttempts();

  const isWithheld = shouldWithholdFindings(design, isRevealed);

  // Asked for the solved input, so the figures are on screen before this second question goes out.
  const refusingWithoutCaches = useRefusingWithoutCaches(input, !isWithheld);

  const configText = useRepositoryBinding()?.snapshot.configText;
  const ignoreList = useMemo(() => readIgnoreList(configText), [configText]);

  const allFindings = useMemo(
    () =>
      isWithheld
        ? []
        : collectFindings(
            rules,
            buildRuleContext(
              design,
              solution,
              components,
              workload,
              input.trafficFactor,
              refusingWithoutCaches,
            ),
          ),
    [design, solution, workload, input.trafficFactor, refusingWithoutCaches, isWithheld],
  );

  /*
   * Split after the rules ran, as the command line does: a sharper rule that is switched off still
   * takes the place of the general one, so that the board and the gate list the same issues.
   */
  const { findings, ignored } = useMemo(() => {
    const isIgnored = ({ ruleId }: Finding) => ignoreList.ruleIds.has(ruleId);
    return {
      findings: allFindings.filter((finding) => !isIgnored(finding)),
      ignored: { ...ignoreList, findings: allFindings.filter(isIgnored) },
    };
  }, [allFindings, ignoreList]);

  return (
    <WithheldContext value={isWithheld}>
      <IgnoredContext value={ignored}>
        <FindingsContext value={findings}>{children}</FindingsContext>
      </IgnoredContext>
    </WithheldContext>
  );
}

export function useFindings(): Finding[] {
  const findings = useContext(FindingsContext);
  if (!findings) throw new Error("useFindings must be called inside <FindingsProvider>");
  return findings;
}

export const useIgnoredIssues = (): IgnoredIssues => useContext(IgnoredContext);

/** Whether an empty findings list means "withheld" rather than "nothing fired". */
export const useFindingsWithheld = (): boolean => useContext(WithheldContext);
