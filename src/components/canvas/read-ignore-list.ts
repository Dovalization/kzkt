import { readConfigIgnores } from "kzkt/cli/config";

/** What the project's config file switches off, as the board takes it. */
export interface IgnoreList {
  ruleIds: ReadonlySet<string>;
  /** One sentence for each entry that names an old id, as the command line says it. */
  notices: readonly string[];
  /** Why the file cannot be used. No rule is switched off then. */
  problem: string | undefined;
}

export const NO_IGNORE_LIST: IgnoreList = { ruleIds: new Set(), notices: [], problem: undefined };

export const readIgnoreList = (configText: string | undefined): IgnoreList => {
  if (configText === undefined) return NO_IGNORE_LIST;
  const reading = readConfigIgnores(configText);
  if (reading.kind === "refused") return { ...NO_IGNORE_LIST, problem: reading.reason };
  return { ruleIds: reading.ruleIds, notices: reading.notices, problem: undefined };
};
