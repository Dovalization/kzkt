import { RULES } from "kzkt/registry/loader";
import { RENAMED_RULE_IDS, RETIRED_RULE_IDS } from "kzkt/registry/renamed-rule-ids";
import { Severity } from "kzkt/registry/rule";
import { SOLVE_ISSUE_CATALOGUE } from "kzkt/simulation/solver";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

import { FILE_ISSUES } from "./file-issues";
import { type IgnoredRules, resolveIgnoredRules } from "./ignored-rules";
import { findNearest } from "./mistakes";

/**
 * `kzkt.config.yaml` — what a repository gates on.
 *
 * The split this file exists for: **the workload declares what traffic EXISTS,
 * and the config declares what we GATE on.** A `--traffic` flag was rejected
 * for that reason — an issue quoted without its factor is a misleading
 * issue, and the traffic a team blocks merges at should be reviewable like
 * everything else rather than living in a workflow argument somebody edited
 * once. `WorkloadInput.profiles` already means exactly this, so `gateProfiles`
 * names profiles rather than inventing a second way to say a number.
 *
 * `.config` in the name is deliberate: a bare kzkt.yaml sitting near the
 * `kzkt/` directories the format creates is ambiguity nobody needs.
 */

export const FailOn = z.enum(["error", "warn", "never"]);
export type FailOn = z.infer<typeof FailOn>;

/** The levels that a config file can state, in the words that `check` prints. */
export const RuleLevel = z.enum(["error", "warn", "note"], {
  error: (issue) =>
    `\`${String(issue.input)}\` is not \`error\`, \`warn\` or \`note\`. \`note\` reports and never blocks`,
});
export type RuleLevel = z.infer<typeof RuleLevel>;

export const CliConfig = z.strictObject({
  /** What blocks. Warnings still annotate below the threshold — see `check.ts`. */
  failOn: FailOn.optional(),
  /**
   * Rule ids the gate does not fail on. They are still reported.
   *
   * Rule-level only. Per-issue suppression is what every linter eventually
   * grows and what every linter's first attempt gets wrong: it wants a
   * justification field, an expiry story and a review conversation, and the
   * subject it would name here is a UUID that breaks silently when a node is
   * recreated. Real usage says whether the need is per-issue or merely
   * per-rule-per-directory, and the second is far cheaper to build.
   */
  ignore: z.array(z.string()).optional(),
  /**
   * Which named workload profiles the gate runs. Absent runs the workload as
   * declared, once.
   */
  gateProfiles: z.array(z.string()).optional(),
  /**
   * The level of a rule in each design of the repository, in place of the level of the rule. No
   * level hides an issue: `note` reports and never blocks, as a rule of `ignore` does.
   */
  rules: z.record(z.string(), RuleLevel).optional(),
});
export type CliConfig = z.infer<typeof CliConfig>;

export const CONFIG_FILE = "kzkt.config.yaml";

export const DEFAULT_CONFIG: Required<Pick<CliConfig, "failOn">> & CliConfig = {
  failOn: "error",
};

/** Why a config file cannot be used, as the sentence that a person reads. */
export class ConfigError extends Error {}

/** Every key this build reads, so a refusal can name the alternatives. */
const formatConfigKeys = (): string => Object.keys(CliConfig.shape).sort().join("`, `");

/** The config that the text of the file states. A YAML error is thrown as the reader gives it. */
export const parseConfig = (text: string): CliConfig => {
  const parsed = CliConfig.safeParse(parseYaml(text) ?? {});
  if (parsed.success) return parsed.data;

  /*
   * Named, not dumped. A `ZodError`'s own message is a JSON array of issues,
   * and this one is read by somebody whose build just failed on a file they
   * hand-wrote — the same audience `checkDesign` formats for, in the same shape.
   */
  const unknown = parsed.error.issues.flatMap((issue) =>
    issue.code === "unrecognized_keys" ? issue.keys : [],
  );

  if (unknown.length > 0) {
    throw new ConfigError(
      `${CONFIG_FILE} sets \`${unknown.join("`, `")}\`, which this build does not read. ` +
        `It reads \`${formatConfigKeys()}\` — an unknown key is a typo, or one that needs a newer kzkt.`,
    );
  }

  throw new ConfigError(
    `${CONFIG_FILE}: ${parsed.error.issues
      .map((issue) => `\`${issue.path.join(".")}\`: ${issue.message}`)
      .join("; ")}`,
  );
};

const NO_END_VALUE = "the figures have no end value";

/** Why each issue that cannot be switched off stays on. */
export const REASONS_TO_STAY_ON: Readonly<Record<string, string>> = {
  "solve.did-not-converge": NO_END_VALUE,
  "solve.oscillates": NO_END_VALUE,
  "solve.sync-cycle-latency-unbounded": NO_END_VALUE,
  "solve.request-class-source-missing": "the figures leave its traffic out",
  "kzkt.unreadable": "the file has no other result",
};

const assertCanSwitchOff = (ids: readonly string[]): void => {
  const id = ids.find((each) => Object.hasOwn(REASONS_TO_STAY_ON, each));
  if (id === undefined) return;
  throw new ConfigError(
    `${CONFIG_FILE}: "${id}" cannot be switched off: ${REASONS_TO_STAY_ON[id] ?? ""}.`,
  );
};

/** The ids that the `ignore` list of the config file can name. */
export const listSwitchableIds = (): ReadonlySet<string> =>
  new Set([
    ...RULES.map((rule) => rule.id),
    ...[...SOLVE_ISSUE_CATALOGUE, ...FILE_ISSUES]
      .filter((issue) => issue.isSwitchable)
      .map((issue) => issue.ruleId),
  ]);

/** What follows a sentence about ids that no rule has: the ids that were meant, where one is near. */
const formatMeant = (typedIds: readonly string[], knownIds: ReadonlySet<string>): string => {
  const meant = typedIds.flatMap((typed) => findNearest(typed, [...knownIds]) ?? []);
  return meant.length === 0
    ? ""
    : `. Did you mean ${meant.map((id) => `\`${id}\``).join(" and ")}?`;
};

/** The rules that the `ignore` list switches off, or a `ConfigError` for an entry that it cannot name. */
export const readIgnoredRules = ({ ignore = [] }: CliConfig): IgnoredRules => {
  const switchableIds = listSwitchableIds();
  const resolved = resolveIgnoredRules(ignore, switchableIds, RENAMED_RULE_IDS, RETIRED_RULE_IDS);
  const { unknownIds } = resolved;
  assertCanSwitchOff(unknownIds);
  // A typo'd suppression that appears to work is how a gate stops gating.
  if (unknownIds.length > 0) {
    throw new ConfigError(
      `${CONFIG_FILE} ignores ${unknownIds.map((id) => `\`${id}\``).join(", ")}, which no rule declares${formatMeant(unknownIds, switchableIds)}`,
    );
  }
  return resolved;
};

/** What the `rules` map of `kzkt.config.yaml` states, once an old id is read as its new id. */
export interface RuleLevels {
  /** The level that the file states, by the current id of each rule. */
  levels: ReadonlyMap<string, Severity>;
  /** One line for each key that is an old id, saying what the id is now, or that it is gone. */
  notices: readonly string[];
}

/** An issue that cannot be switched off can go up and not down, for the reason that keeps it on. */
const assertNotBelowOwnLevel = (ruleId: string, level: Severity): void => {
  if (!Object.hasOwn(REASONS_TO_STAY_ON, ruleId)) return;
  const own = [...SOLVE_ISSUE_CATALOGUE, ...FILE_ISSUES].find((issue) => issue.ruleId === ruleId);
  if (own === undefined) return;
  if (Severity.options.indexOf(level) >= Severity.options.indexOf(own.severity)) return;
  throw new ConfigError(
    `${CONFIG_FILE}: "${ruleId}" cannot go below \`${own.severity}\`: ${REASONS_TO_STAY_ON[ruleId] ?? ""}. Set \`${own.severity}\`, or remove the line.`,
  );
};

/** The level that the `rules` map states for each rule, or a `ConfigError` for an entry that it cannot hold. */
export const readRuleLevels = (config: CliConfig): RuleLevels => {
  const nameableIds = new Set([...listSwitchableIds(), ...Object.keys(REASONS_TO_STAY_ON)]);
  const ignoredIds = readIgnoredRules(config).ruleIds;
  const levels = new Map<string, Severity>();
  const notices: string[] = [];

  for (const [key, level] of Object.entries(config.rules ?? {})) {
    const named = resolveIgnoredRules([key], nameableIds, RENAMED_RULE_IDS, RETIRED_RULE_IDS);
    if (named.unknownIds.length > 0) {
      throw new ConfigError(
        `${CONFIG_FILE} names \`${key}\` in \`rules\`, which no rule declares${formatMeant([key], nameableIds)}`,
      );
    }
    notices.push(...named.notices);
    const [ruleId] = named.ruleIds;
    // A retired id states nothing. Its notice says so.
    if (ruleId === undefined) continue;
    if (levels.has(ruleId)) {
      throw new ConfigError(
        `${CONFIG_FILE} names \`${ruleId}\` twice in \`rules\`, by an old name and by its name of today. Name it once.`,
      );
    }
    if (ignoredIds.has(ruleId)) {
      throw new ConfigError(
        `${CONFIG_FILE} names \`${ruleId}\` in \`ignore\` and in \`rules\`, and \`ignore\` means \`note\`. Keep one of the two.`,
      );
    }
    const severity = level === "note" ? "info" : level;
    assertNotBelowOwnLevel(ruleId, severity);
    levels.set(ruleId, severity);
  }

  return { levels, notices };
};

export type ConfigReading =
  | {
      kind: "read";
      /** The rules that `ignore` switches off. */
      ruleIds: ReadonlySet<string>;
      /** The level that `rules` states, by the current id of each rule. */
      levels: ReadonlyMap<string, Severity>;
      notices: readonly string[];
    }
  | { kind: "refused"; reason: string };

/**
 * What `ignore` and `rules` state, for a caller that shows the refusal and goes on, as the board
 * does. It refuses what `kzkt check` refuses.
 */
export const readRuleConfig = (text: string): ConfigReading => {
  try {
    const config = parseConfig(text);
    const { ruleIds, notices } = readIgnoredRules(config);
    const ruleLevels = readRuleLevels(config);
    return {
      kind: "read",
      ruleIds,
      levels: ruleLevels.levels,
      notices: [...notices, ...ruleLevels.notices],
    };
  } catch (error) {
    if (error instanceof ConfigError) return { kind: "refused", reason: error.message };
    // A YAML error draws the line and a caret under its first line.
    const [firstLine = ""] = String(error instanceof Error ? error.message : error).split("\n");
    return { kind: "refused", reason: `${CONFIG_FILE}: ${firstLine.replace(/:$/, "")}` };
  }
};
