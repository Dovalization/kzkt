import { describeSlip } from "kzkt/design/format/slips";
import { formatPath } from "kzkt/design/format/text";

import { CONFIG_FILE } from "./config";
import { IGNORE_ENTRY_ISSUE, SLIP_ISSUES, UNREADABLE_FILE } from "./file-issues";
import { buildIssueGroups, formatIssueCount, SEVERITIES, SEVERITY_NOUN } from "./issue-groups";
import { formatStricterNote, type Stricter } from "./stricter";
import { type Paint, plain, SEVERITY_TONE, SEVERITY_WORD, wrap } from "./terminal";
import { formatUnreadInCheck, isUnreadFailing, type UnreadDesign } from "./unread-design";

import type { CheckedProfile, CheckResult } from "./check";
import type { PositionMap } from "kzkt/design/format/positions";
import type { FileSlip } from "kzkt/design/format/slips";
import type { Severity } from "kzkt/registry/rule";
import type { Issue, IssueSubject } from "kzkt/simulation/output";

/**
 * Three ways to say the same thing: to a person, to GitHub, to any tool.
 */

export type ReportFormat = "human" | "sarif" | "github";

export interface ReportVersions {
  engine: string;
  registry: string;
  rules: string;
}

/** One issue, one subject, one place to point. */
export interface Annotation {
  file: string;
  /** Absent for an issue about the whole design, and for a migrated file. */
  line: number | undefined;
  severity: Severity;
  ruleId: string;
  title: string;
  message: string;
  /** The profile that produced it, when the config named more than one. */
  profile: string | undefined;
  /** The names of the nodes that fail because of this issue, as one line. */
  alsoFailing?: string | undefined;
  /** The design's own `ignore` list names it. It is reported, and it never blocks. */
  isIgnored?: boolean;
  /** The node or edge of the annotation, where it has one. */
  placeId?: string | undefined;
  /**
   * The running version made the rule stricter at this place, so the issue does not count at its
   * own level until the next version. `getCountedSeverity` gives the level that counts.
   */
  stricter?: Stricter | undefined;
  /**
   * The level that the rule declares, where a line of `rules` in the config file decides how the
   * issue counts. `severity` is then the level of the config file, and `stricter` is absent.
   */
  ruleSeverity?: Severity | undefined;
  /**
   * `ignore` of the config file names the rule. It is reported at its level, it never blocks, and
   * `stricter` is absent.
   */
  isIgnoredByConfig?: boolean;
}

/** What the config file says about rules: a level for some, and the rules that it ignores. */
export interface RuleConfig {
  levels: ReadonlyMap<string, Severity>;
  ignoredRules: ReadonlySet<string>;
}

export interface Report {
  annotations: readonly Annotation[];
  /** Files that could not be read or did not hold together. */
  rejected: readonly { file: string; reason: string }[];
  /** How many designs the run read, the ones that it rejected included. */
  designCount: number;
  versions: ReportVersions;
}

/**
 * Where a subject sits in the file.
 */
const getLineNumber = (
  subject: IssueSubject,
  positions: PositionMap | undefined,
): number | undefined =>
  positions?.get(`${subject.kind === "node" ? "nodes" : "edges"}.${subject.id}`)?.line;

/**
 * One annotation per SUBJECT.
 * An issue naming three nodes is three places a user has to look.
 */
export const annotations = (
  issue: Issue,
  file: string,
  positions: PositionMap | undefined,
  profile: string | undefined,
  getNodeName: (nodeId: string) => string = (nodeId) => nodeId,
): Annotation[] => {
  const shared = {
    alsoFailing: issue.alsoFailing?.map(getNodeName).join(", "),
    file,
    severity: issue.severity,
    ruleId: issue.ruleId,
    title: issue.title,
    message: issue.message,
    profile,
  };

  if (issue.subjects.length === 0) return [{ ...shared, line: undefined }];

  return issue.subjects.map((subject) => ({
    ...shared,
    line: getLineNumber(subject, positions),
    placeId: subject.id,
  }));
};

/** A slip in the file, as a note: it says something about the text, and no build fails for it. */
/** An item of a list is keyed by its index in brackets, not as a key of a mapping. */
const getIgnoreLine = (positions: PositionMap | undefined, index: string): number | undefined =>
  positions?.get(`ignore[${index}]`)?.line;

const buildSlipAnnotation = (
  slip: FileSlip,
  file: string,
  positions: PositionMap | undefined,
): Annotation => ({
  file,
  line:
    slip.keyPath[0] === "ignore"
      ? getIgnoreLine(positions, slip.keyPath[1] ?? "")
      : positions?.get(formatPath(slip.keyPath))?.line,
  severity: SLIP_ISSUES[slip.kind].severity,
  ruleId: SLIP_ISSUES[slip.kind].ruleId,
  title: SLIP_ISSUES[slip.kind].title,
  message: describeSlip(slip),
  profile: undefined,
});

/** An entry of `ignore` that does nothing or names an old id, at its line. */
const buildIgnoreNote = (
  { text: message, index }: { text: string; index: number },
  file: string,
  positions: PositionMap | undefined,
): Annotation => ({
  file,
  line: getIgnoreLine(positions, index.toString()),
  severity: IGNORE_ENTRY_ISSUE.severity,
  ruleId: IGNORE_ENTRY_ISSUE.ruleId,
  title: IGNORE_ENTRY_ISSUE.title,
  message,
  profile: undefined,
});

const IGNORED_MARK = "(ignored in the design)";

/** Where the config file decides how an issue counts, or ignores its rule. Empty for the rest. */
const formatConfigMark = ({ severity, ruleSeverity, isIgnoredByConfig }: Annotation): string => {
  if (ruleSeverity !== undefined) return `(${SEVERITY_NOUN[severity]} in ${CONFIG_FILE})`;
  return isIgnoredByConfig ? `(ignored in ${CONFIG_FILE})` : "";
};

/** What follows the rule id of an issue. */
const listMarks = (annotation: Annotation): string[] =>
  [formatConfigMark(annotation), annotation.isIgnored ? IGNORED_MARK : ""].filter(
    (mark) => mark !== "",
  );

/** The places that designs switch off, each counted once, also where two profiles find it. */
const countIgnoredPlaces = (annotations: readonly Annotation[]): number =>
  new Set(
    annotations
      .filter((each) => each.isIgnored)
      .map(({ file, ruleId, placeId }) => JSON.stringify([file, ruleId, placeId])),
  ).size;

/** So that a switched-off problem leaves a trace in the last lines of a run. */
const formatIgnoredCount = (annotations: readonly Annotation[]): string[] => {
  const count = countIgnoredPlaces(annotations);
  if (count === 0) return [];
  return [`${count} place${count === 1 ? "" : "s"} ignored in the designs.`];
};

/** The nodes that fail because of an issue, as a sentence after its message. */
const formatAlsoFailing = (annotation: Annotation): string =>
  annotation.alsoFailing === undefined ? "" : ` Also failing: ${annotation.alsoFailing}.`;

// ── human ──

const formatPlace = (annotation: Annotation): string =>
  annotation.line === undefined ? annotation.file : `${annotation.file}:${annotation.line}`;

/**
 * The annotations of each issue together. One issue of a file is one claim, at each place that it
 * names.
 */
/** The severity, the title and the rule id on the first line, then each place, then the claim. */
const formatHumanIssue = (places: readonly Annotation[], paint: Paint): string => {
  const [annotation] = places;
  if (annotation === undefined) return "";
  const severity = SEVERITY_WORD[annotation.severity].padEnd(5);
  const indent = " ".repeat(2 + severity.length + 2);
  const marks = listMarks(annotation)
    .map((mark) => ` ${paint(mark, "dim")}`)
    .join("");
  const heading = `${paint(annotation.title, "bold")} ${paint(`(${annotation.ruleId})`, "dim")}${marks}`;
  const claim =
    annotation.message +
    formatStricterNote(annotation.stricter, annotation.severity) +
    (annotation.profile === undefined ? "" : ` [${annotation.profile}]`);
  return [
    wrap(heading, `  ${paint(severity, SEVERITY_TONE[annotation.severity])}  `, indent),
    ...[...new Set(places.map(formatPlace))].map((place) => `${indent}${place}`),
    wrap(claim, indent),
    ...(annotation.alsoFailing === undefined
      ? []
      : [wrap(`Also failing: ${annotation.alsoFailing}`, indent)]),
  ].join("\n");
};

export const formatHumanReport = (
  report: Report,
  paint: Paint = plain,
  verdictLine?: string,
): string => {
  const issues = buildIssueGroups(report.annotations);
  const lines = [
    ...report.rejected.map((each) =>
      wrap(`${paint(each.file, "red")}: ${each.reason}`, "  ", "    "),
    ),
    ...issues.map((places) => formatHumanIssue(places, paint)),
  ];

  const designsRead = `${report.designCount} design${report.designCount === 1 ? "" : "s"} read.`;
  const counted = formatIssueCount(report);

  // The three versions on every run, because the first question a red pipeline
  // raises is whether the design got worse or the rules got stricter.
  const stamp = `kzkt ${report.versions.engine}  registry ${report.versions.registry}  rules ${report.versions.rules}`;

  return [
    ...lines,
    ...(lines.length === 0 ? [] : [""]),
    counted === "" ? designsRead : `${designsRead} ${counted}`,
    ...formatIgnoredCount(report.annotations),
    ...(verdictLine === undefined ? [] : [wrap(verdictLine, "")]),
    paint(stamp, "dim"),
    "",
  ].join("\n");
};

// ── GitHub workflow commands ──

const GITHUB_LEVEL: Record<Severity, string> = {
  error: "error",
  warn: "warning",
  info: "notice",
};

// A workflow command is one line, and `:` and `,` also end a property. The two functions follow
// `escapeData` and `escapeProperty` of actions/toolkit, because GitHub's page says nothing of this.
const toCommandData = (text: string): string =>
  text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");

const toCommandProperty = (text: string): string =>
  toCommandData(text).replaceAll(":", "%3A").replaceAll(",", "%2C");

/** An annotation on the pull request for each file that looks like a design and is not read. */
export const formatGithubUnread = (
  unread: readonly UnreadDesign[],
  engineVersion: string,
): string =>
  unread
    .map((file) => {
      const level = isUnreadFailing(engineVersion) ? "error" : "warning";
      const where = [
        `file=${toCommandProperty(file.path)}`,
        ...(file.line === undefined ? [] : [`line=${file.line.toString()}`]),
      ].join(",");
      return `::${level} ${where}::${toCommandData(formatUnreadInCheck(file, engineVersion))}\n`;
    })
    .join("");

/** `::error file=…,line=…::message` — what Actions turns into an annotation. */
export const formatGithubReport = (report: Report, verdictLine?: string): string =>
  [
    ...report.rejected.map(
      (each) => `::error file=${toCommandProperty(each.file)}::${toCommandData(each.reason)}`,
    ),
    ...report.annotations.map((each) => {
      const where = [
        `file=${toCommandProperty(each.file)}`,
        ...(each.line === undefined ? [] : [`line=${each.line.toString()}`]),
        `title=${toCommandProperty(each.title)}`,
      ].join(",");
      const body =
        `${each.message}${formatAlsoFailing(each)} (${each.ruleId})` +
        listMarks(each)
          .map((mark) => ` ${mark}`)
          .join("") +
        formatStricterNote(each.stricter, each.severity) +
        (each.profile === undefined ? "" : ` [profile: ${each.profile}]`);
      // A notice, so that a pull request shows it and does not mark it as a problem.
      const level = each.isIgnored ? GITHUB_LEVEL.info : GITHUB_LEVEL[each.severity];
      return `::${level} ${where}::${toCommandData(body)}`;
    }),
    `kzkt: ${report.designCount} design${report.designCount === 1 ? "" : "s"} read.`,
    ...formatIgnoredCount(report.annotations).map((line) => `kzkt: ${line}`),
    ...(verdictLine === undefined ? [] : [`kzkt: ${verdictLine}`]),
    "",
  ].join("\n");

// ── SARIF ──

const SARIF_LEVEL: Record<Severity, string> = {
  error: "error",
  warn: "warning",
  info: "note",
};

/**
 * SARIF 2.1.0. `region` is omitted entirely where there is no line, which is
 * what the spec wants for a file-level result — a `startLine: 0` would be
 * invalid and a `startLine: 1` would be a lie.
 */
export const formatSarifReport = (report: Report): string => {
  const ruleIds = [...new Set(report.annotations.map((each) => each.ruleId))].sort();
  const titleById = new Map(report.annotations.map((each) => [each.ruleId, each.title]));

  const document = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "kzkt",
            version: report.versions.engine,
            informationUri: "https://github.com/Dovalization/kzkt",
            rules: ruleIds.map((id) => ({
              id,
              shortDescription: { text: titleById.get(id) ?? id },
            })),
          },
        },
        // Not `properties`, which SARIF treats as free-form: these three are
        // what makes a failure attributable, so they go where a consumer that
        // knows nothing about us will still surface them.
        versionControlProvenance: undefined,
        properties: {
          registryVersion: report.versions.registry,
          rulesVersion: report.versions.rules,
        },
        results: [
          ...report.rejected.map((each) => ({
            ruleId: UNREADABLE_FILE.ruleId,
            level: "error",
            message: { text: each.reason },
            locations: [{ physicalLocation: { artifactLocation: { uri: each.file } } }],
          })),
          ...report.annotations.map((each) => {
            const configMark = formatConfigMark(each);
            return {
              ruleId: each.ruleId,
              // GitHub's page on SARIF does not name `suppressions` among what it reads, so an
              // ignored result is a note, which opens no alert of an error.
              level: each.isIgnored ? SARIF_LEVEL.info : SARIF_LEVEL[each.severity],
              message: {
                text:
                  each.message +
                  formatAlsoFailing(each) +
                  (configMark === "" ? "" : ` ${configMark}`) +
                  formatStricterNote(each.stricter, each.severity) +
                  (each.profile === undefined ? "" : ` [profile: ${each.profile}]`),
              },
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: { uri: each.file },
                    ...(each.line === undefined ? {} : { region: { startLine: each.line } }),
                  },
                },
              ],
              // For the readers of SARIF that do read it.
              ...(each.isIgnored ? { suppressions: [{ kind: "inSource" }] } : {}),
            };
          }),
        ],
      },
    ],
  };

  // `undefined` members vanish, which is how `versionControlProvenance` above
  // documents its own absence without emitting an invalid empty array.
  return `${JSON.stringify(document, null, 2)}\n`;
};

/** Only the human report is painted: the other two are read by programs. */
export const formatReport = (
  report: Report,
  format: ReportFormat,
  paint: Paint = plain,
  verdictLine?: string,
): string => {
  if (format === "sarif") return formatSarifReport(report);
  if (format === "github") return formatGithubReport(report, verdictLine);
  return formatHumanReport(report, paint, verdictLine);
};

const NO_RULE_CONFIG: RuleConfig = { levels: new Map(), ignoredRules: new Set() };

/**
 * A level in `rules` is the level of the issue. The config file decides for a rule that it names,
 * in `rules` or in `ignore`, so the note of the first version would be false there. A line that
 * states the level of the rule decides nothing, unless the rule only reports in this version. The
 * two never name one rule: the config file is refused before.
 */
const withRuleConfig = (place: Annotation, { levels, ignoredRules }: RuleConfig): Annotation => {
  const level = levels.get(place.ruleId);
  if (level !== undefined) {
    const isAsWithNoLine = level === place.severity && place.stricter === undefined;
    return isAsWithNoLine
      ? place
      : { ...place, severity: level, ruleSeverity: place.severity, stricter: undefined };
  }
  return ignoredRules.has(place.ruleId)
    ? { ...place, isIgnoredByConfig: true, stricter: undefined }
    : place;
};

/** The issues arrive errors first, and a level of the config file can move one. */
const listWorstFirst = (places: readonly Annotation[]): Annotation[] =>
  SEVERITIES.flatMap((level) => places.filter((place) => place.severity === level));

/** What the outcome of a whole run is, before a threshold is applied. */
export const toReport = (
  outcomes: readonly CheckResult[],
  positionsFor: (designPath: string) => PositionMap | undefined,
  versions: ReportVersions,
  ruleConfig: RuleConfig = NO_RULE_CONFIG,
): Report => ({
  annotations: outcomes.flatMap((outcome) => {
    if (outcome.kind !== "checked") return [];
    const { designPath } = outcome.design;
    // A migrated file has no positions to point at, and says so at
    // file level rather than guessing — FORMAT §8.4.
    const positions = outcome.migrated ? undefined : positionsFor(designPath);
    // The issues arrive errors first, and a note on the text of the file goes after them.
    const toPlaces = (issue: Issue, { profile, findStricter }: CheckedProfile): Annotation[] =>
      annotations(issue, designPath, positions, profile, (nodeId) =>
        outcome.getNodeName(nodeId),
      ).map((place) =>
        withRuleConfig(
          { ...place, stricter: findStricter(place.ruleId, place.placeId) },
          ruleConfig,
        ),
      );
    return [
      ...outcome.profiles.flatMap((each) =>
        listWorstFirst(each.issues.flatMap((issue) => toPlaces(issue, each))),
      ),
      ...outcome.profiles.flatMap((each) =>
        // An ignored place never blocks, so the note of the first version would be false there.
        listWorstFirst(each.ignored.flatMap((issue) => toPlaces(issue, each))).map((place) => ({
          ...place,
          isIgnored: true,
          stricter: undefined,
        })),
      ),
      ...outcome.slips
        .map((slip) => buildSlipAnnotation(slip, designPath, positions))
        .map((note) =>
          outcome.wholeIgnores.has(note.ruleId) ? { ...note, isIgnored: true } : note,
        )
        .map((note) => withRuleConfig(note, ruleConfig)),
      ...outcome.ignoreNotes.map((note) =>
        withRuleConfig(buildIgnoreNote(note, designPath, positions), ruleConfig),
      ),
    ];
  }),
  rejected: outcomes.flatMap((outcome) =>
    outcome.kind === "checked" ? [] : [{ file: outcome.design.designPath, reason: outcome.reason }],
  ),
  designCount: outcomes.length,
  versions,
});
