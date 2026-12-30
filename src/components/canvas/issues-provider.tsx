"use client";

import { createContext, useContext, useMemo } from "react";

import { resolveDesignIgnores } from "kzkt/cli/design-ignores";
import { shouldWithholdIssues } from "kzkt/scenario/issues-gate";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectSplitIssues, withRuleLevels } from "kzkt/simulation/rules/issues-pipeline";

import { useAttempts } from "./attempt-provider";
import { useRepositoryBinding } from "./design-provider";
import { type IgnoreList, NO_IGNORE_LIST, readProjectRules } from "./read-project-rules";
import { components, rules } from "./registry";
import { useSolution, useSolvedDesign, useSolveInput } from "./solution-provider";
import { useRefusingWithoutCaches } from "./use-refusing-without-caches";

import type { IgnoreEntry } from "kzkt/design/design";
import type { Severity } from "kzkt/registry/rule";
import type { Issue } from "kzkt/simulation/output";
import type { ReactNode } from "react";

/**
 * Everything the surface has to say, ranked: the solver's issues and the registry's, merged through
 * one comparator, each at the level that the project's config file gives its rule.
 *
 * A provider of its own, because `solve()` reports facts about an iteration, rules make claims about a
 * design, and `SolveResult.issues` stays solver-only. Nested inside the solution provider, because
 * rules read the solution and never feed it.
 */
const IssuesContext = createContext<Issue[] | null>(null);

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
 * A second context rather than a richer `useIssues`, because six callers want
 * the list and one wants this.
 */
const WithheldContext = createContext(false);

/**
 * The issues that the design or the project switches off. They are in no count and on no mark.
 * `ruleIds` are those of the project's config file.
 */
export interface IgnoredIssues extends IgnoreList {
  issues: readonly Issue[];
  /** The rules that are off everywhere, by the config file or by the design. */
  wholeRuleIds: ReadonlySet<string>;
  /** The design's entries that take effect. */
  designEntries: readonly IgnoreEntry[];
  /** What to say about an entry of the design that does nothing or names an old id. */
  designNotes: readonly string[];
}

const IgnoredContext = createContext<IgnoredIssues>({
  ...NO_IGNORE_LIST,
  issues: [],
  wholeRuleIds: new Set(),
  designEntries: [],
  designNotes: [],
});

interface IssuesProviderProps {
  children: ReactNode;
}

export function IssuesProvider({ children }: IssuesProviderProps) {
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
   * Not inside `collectIssues`, which answers what a ruleset says about a design and has other callers
   * (`tests/simulation/rule-corpus.test.ts` and the checks of the scenario starters) that need the rules to speak.
   */
  const { isRevealed } = useAttempts();

  const isWithheld = shouldWithholdIssues(design, isRevealed);

  // Asked for the solved input, so the figures are on screen before this second question goes out.
  const refusingWithoutCaches = useRefusingWithoutCaches(input, !isWithheld);

  const configText = useRepositoryBinding()?.snapshot.configText;
  const { ignoreList, levels: projectLevels } = useMemo(
    () => readProjectRules(configText),
    [configText],
  );
  // A scenario grades what a learner would else switch off, so it reads no list.
  const writtenEntries = design.scenarioId === undefined ? design.ignore : undefined;
  const designIgnores = useMemo(() => resolveDesignIgnores(writtenEntries), [writtenEntries]);

  /*
   * Split after the rules ran, as the command line does: a sharper rule that is switched off still
   * takes the place of the general one, so that the board and the gate list the same issues.
   */
  const { issues, ignored } = useMemo(() => {
    const projectEntries = [...ignoreList.ruleIds].map((rule) => ({ rule }));
    const entries: IgnoreEntry[] = [...projectEntries, ...designIgnores.entries];
    const split = isWithheld
      ? { issues: [], ignored: [] }
      : collectSplitIssues(
          rules,
          buildRuleContext(
            design,
            solution,
            components,
            workload,
            input.trafficFactor,
            refusingWithoutCaches,
          ),
          entries,
        );
    // A scenario grades each issue at the level of its rule, as it reads no list of the design.
    const levels = design.scenarioId === undefined ? projectLevels : new Map<string, Severity>();
    return {
      issues: withRuleLevels(split.issues, levels),
      ignored: {
        ...ignoreList,
        issues: withRuleLevels(split.ignored, levels),
        wholeRuleIds: new Set(entries.filter(({ at }) => at === undefined).map(({ rule }) => rule)),
        designEntries: designIgnores.entries,
        designNotes: designIgnores.notes.map(({ text }) => text),
      },
    };
  }, [
    design,
    solution,
    workload,
    input.trafficFactor,
    refusingWithoutCaches,
    isWithheld,
    ignoreList,
    projectLevels,
    designIgnores,
  ]);

  return (
    <WithheldContext value={isWithheld}>
      <IgnoredContext value={ignored}>
        <IssuesContext value={issues}>{children}</IssuesContext>
      </IgnoredContext>
    </WithheldContext>
  );
}

export function useIssues(): Issue[] {
  const issues = useContext(IssuesContext);
  if (!issues) throw new Error("useIssues must be called inside <IssuesProvider>");
  return issues;
}

export const useIgnoredIssues = (): IgnoredIssues => useContext(IgnoredContext);

/** Whether an empty issues list means "withheld" rather than "nothing fired". */
export const useIssuesWithheld = (): boolean => useContext(WithheldContext);
