import { RULES } from "kzkt/registry/loader";
import { RENAMED_RULE_IDS, RETIRED_RULE_IDS } from "kzkt/registry/renamed-rule-ids";
import { SOLVE_ISSUE_CATALOGUE } from "kzkt/simulation/solver";

import { listSwitchableIds, REASONS_TO_STAY_ON } from "./config";
import { FILE_ISSUES } from "./file-issues";
import { formatRenameNotice, formatRetiredNotice } from "./ignored-rules";

import type { IgnoreEntry } from "kzkt/design/design";

/** The titles of everything that an `ignore` entry can name. */
const TITLES: ReadonlyMap<string, string> = new Map([
  ...RULES.map((rule) => [rule.id, rule.title] as const),
  ...[...SOLVE_ISSUE_CATALOGUE, ...FILE_ISSUES].map(
    (issue) => [issue.ruleId, issue.title] as const,
  ),
]);

/** The title of the rule that an entry names, or the id as written where nothing has it. */
export const getIgnoredTitle = (ruleId: string): string =>
  TITLES.get(RENAMED_RULE_IDS[ruleId] ?? ruleId) ?? ruleId;

/** The two calls of the first are one fact, and a note about the file is at no node and no call. */
const WHOLE_DESIGN_ONLY: ReadonlySet<string> = new Set([
  "traffic.same-call-twice",
  ...FILE_ISSUES.map(({ ruleId }) => ruleId),
]);

/** Whether the rule takes an entry for the whole design only. */
export const takesNoPlace = (ruleId: string): boolean => WHOLE_DESIGN_ONLY.has(ruleId);

export interface DesignIgnores {
  /** The entries that take effect, each under the id that the rule has now. */
  entries: readonly IgnoreEntry[];
  /** One for each entry that does nothing, or that names an old id. */
  notes: readonly { entry: IgnoreEntry; text: string }[];
}

type Resolution = { entry: IgnoreEntry | undefined; text: string | undefined };

const resolveEntry = (entry: IgnoreEntry, switchable: ReadonlySet<string>): Resolution => {
  const reason = REASONS_TO_STAY_ON[entry.rule];
  if (reason !== undefined) {
    return { entry: undefined, text: `\`${entry.rule}\` cannot be switched off: ${reason}.` };
  }

  const renamedTo = RENAMED_RULE_IDS[entry.rule];
  const rule = switchable.has(entry.rule) ? entry.rule : renamedTo;
  if (rule === undefined || !switchable.has(rule)) {
    const text = RETIRED_RULE_IDS.has(entry.rule)
      ? `${formatRetiredNotice(entry.rule)} Remove it from the file.`
      : `\`ignore\` names \`${entry.rule}\`, which no rule declares.`;
    return { entry: undefined, text };
  }
  if (entry.at !== undefined && WHOLE_DESIGN_ONLY.has(rule)) {
    const text = `\`${rule}\` is off for the whole design or not at all, so its entry takes no \`at\`.`;
    return { entry: undefined, text };
  }

  const text =
    rule === entry.rule
      ? undefined
      : `${formatRenameNotice(entry.rule, rule)} Change the name in the file.`;
  return { entry: { ...entry, rule }, text };
};

/** What the `ignore` list of a design switches off. No entry stops the check of its file. */
export const resolveDesignIgnores = (ignore: readonly IgnoreEntry[] = []): DesignIgnores => {
  const switchable = listSwitchableIds();
  const resolved = ignore.map((entry) => ({ written: entry, ...resolveEntry(entry, switchable) }));

  return {
    entries: resolved.flatMap(({ entry }) => entry ?? []),
    notes: resolved.flatMap(({ written, text }) =>
      text === undefined ? [] : [{ entry: written, text }],
    ),
  };
};
