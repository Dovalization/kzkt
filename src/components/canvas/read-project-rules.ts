import { readRuleConfig } from "kzkt/cli/config";

import type { Severity } from "kzkt/registry/rule";

/** What the project's config file switches off, as the board takes it. */
export interface IgnoreList {
  ruleIds: ReadonlySet<string>;
  /** One sentence for each entry that names an old id, as the command line says it. */
  notices: readonly string[];
  /** Why the file cannot be used. No rule is switched off or changed then. */
  problem: string | undefined;
}

export const NO_IGNORE_LIST: IgnoreList = { ruleIds: new Set(), notices: [], problem: undefined };

/** What the project's config file says about rules, as the board takes it. */
export interface ProjectRules {
  ignoreList: IgnoreList;
  /** The level that the file gives a rule, by the id of the rule. */
  levels: ReadonlyMap<string, Severity>;
}

const NO_PROJECT_RULES: ProjectRules = { ignoreList: NO_IGNORE_LIST, levels: new Map() };

export const readProjectRules = (configText: string | undefined): ProjectRules => {
  if (configText === undefined) return NO_PROJECT_RULES;
  const reading = readRuleConfig(configText);
  if (reading.kind === "refused") {
    return { ...NO_PROJECT_RULES, ignoreList: { ...NO_IGNORE_LIST, problem: reading.reason } };
  }
  const { ruleIds, levels, notices } = reading;
  return { ignoreList: { ruleIds, notices, problem: undefined }, levels };
};
