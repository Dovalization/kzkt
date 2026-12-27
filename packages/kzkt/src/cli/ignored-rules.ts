/** What an `ignore` list in `kzkt.config.yaml` names, once the renamed ids are read as their new ids. */
export interface IgnoredRules {
  /** The ids of the rules to stop blocking on. Every entry is the current id of a rule. */
  ruleIds: ReadonlySet<string>;
  /** The entries that no rule has, and none ever had. */
  unknownIds: readonly string[];
  /** One line for each entry that names an old id, saying what the id is now, or that it is gone. */
  notices: readonly string[];
}

export const formatRenameNotice = (oldId: string, newId: string): string =>
  `\`${oldId}\` is now \`${newId}\`.`;

export const formatRetiredNotice = (ruleId: string): string => `\`${ruleId}\` is no longer a rule.`;

export const resolveIgnoredRules = (
  ignore: readonly string[],
  currentRuleIds: ReadonlySet<string>,
  renamedRuleIds: Readonly<Record<string, string>>,
  retiredRuleIds: ReadonlySet<string>,
): IgnoredRules => {
  const ruleIds = new Set<string>();
  const unknownIds: string[] = [];
  const notices: string[] = [];

  for (const id of new Set(ignore)) {
    const renamedTo = renamedRuleIds[id];
    if (currentRuleIds.has(id)) {
      ruleIds.add(id);
    } else if (renamedTo !== undefined && currentRuleIds.has(renamedTo)) {
      ruleIds.add(renamedTo);
      notices.push(`${formatRenameNotice(id, renamedTo)} Change the name in the file.`);
    } else if (retiredRuleIds.has(id)) {
      notices.push(`${formatRetiredNotice(id)} Remove it from the file.`);
    } else {
      unknownIds.push(id);
    }
  }

  return { ruleIds, unknownIds, notices };
};
