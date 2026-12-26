import { describeSlip } from "kzkt/design/format/slips";
import { formatPath } from "kzkt/design/format/text";

import { type Paint, plain, SEVERITY_TONE, SEVERITY_WORD, wrap } from "./terminal";

import type { CheckResult } from "./check";
import type { PositionMap } from "kzkt/design/format/positions";
import type { FileSlip } from "kzkt/design/format/slips";
import type { Severity } from "kzkt/registry/rule";
import type { Finding, FindingSubject } from "kzkt/simulation/output";

/**
 * Three ways to say the same thing: to a person, to GitHub, to any tool.
 */

export type ReportFormat = "human" | "sarif" | "github";

export interface ReportVersions {
  engine: string;
  registry: string;
  rules: string;
}

/** One finding, one subject, one place to point. */
export interface Annotation {
  file: string;
  /** Absent for a finding about the whole design, and for a migrated file. */
  line: number | undefined;
  severity: Severity;
  ruleId: string;
  title: string;
  message: string;
  /** The profile that produced it, when the config named more than one. */
  profile: string | undefined;
  /** The names of the nodes that fail because of this issue, as one line. */
  alsoFailing?: string | undefined;
}

export interface Report {
  annotations: readonly Annotation[];
  /** Files that could not be read or did not hold together. */
  rejected: readonly { file: string; reason: string }[];
  /** How many designs the run read, the ones that it rejected included. */
  designCount: number;
  versions: ReportVersions;
  /**
   * Rules that are new in this version of the engine: reported, and not counted against
   * `failOn` until the next version. Absent means none. `Rule.introducedIn`.
   */
  reportOnly?: readonly string[];
}

/**
 * Where a subject sits in the file.
 */
const getLineNumber = (
  subject: FindingSubject,
  positions: PositionMap | undefined,
): number | undefined =>
  positions?.get(`${subject.kind === "node" ? "nodes" : "edges"}.${subject.id}`)?.line;

/**
 * One annotation per SUBJECT.
 * A finding naming three nodes is three places a user has to look.
 */
export const annotations = (
  finding: Finding,
  file: string,
  positions: PositionMap | undefined,
  profile: string | undefined,
  getNodeName: (nodeId: string) => string = (nodeId) => nodeId,
): Annotation[] => {
  const shared = {
    alsoFailing: finding.alsoFailing?.map(getNodeName).join(", "),
    file,
    severity: finding.severity,
    ruleId: finding.ruleId,
    title: finding.title,
    message: finding.message,
    profile,
  };

  if (finding.subjects.length === 0) return [{ ...shared, line: undefined }];

  return finding.subjects.map((subject) => ({
    ...shared,
    line: getLineNumber(subject, positions),
  }));
};

const SLIP_TITLE: Record<FileSlip["kind"], string> = {
  "unread-key": "A key that has no effect",
  "unknown-entry": "An entry that is not in the design",
};

/** A slip in the file, as a note: it says something about the text, and no build fails for it. */
const buildSlipAnnotation = (
  slip: FileSlip,
  file: string,
  positions: PositionMap | undefined,
): Annotation => ({
  file,
  line: positions?.get(formatPath(slip.keyPath))?.line,
  severity: "info",
  ruleId: `file.${slip.kind}`,
  title: SLIP_TITLE[slip.kind],
  message: describeSlip(slip),
  profile: undefined,
});

/**
 * What a finding from a rule new in this version says after its message, in every format — so a
 * green build that reports a warning explains itself.
 */
const formatReportOnlyNote = (report: Report, ruleId: string): string =>
  (report.reportOnly ?? []).includes(ruleId)
    ? ` — new in kzkt ${report.versions.engine}, reported and not blocking`
    : "";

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
const buildIssueGroups = (annotations: readonly Annotation[]): Annotation[][] => {
  const issues = new Map<string, Annotation[]>();
  annotations.forEach((each) => {
    const key = JSON.stringify([each.file, each.ruleId, each.message, each.profile]);
    const places = issues.get(key);
    if (places) places.push(each);
    else issues.set(key, [each]);
  });
  return [...issues.values()];
};

/** The severity, the title and the rule id on the first line, then each place, then the claim. */
const formatHumanIssue = (report: Report, places: readonly Annotation[], paint: Paint): string => {
  const [annotation] = places;
  if (annotation === undefined) return "";
  const severity = SEVERITY_WORD[annotation.severity].padEnd(5);
  const indent = " ".repeat(2 + severity.length + 2);
  const heading = `${paint(annotation.title, "bold")} ${paint(`(${annotation.ruleId})`, "dim")}`;
  const claim =
    annotation.message +
    formatReportOnlyNote(report, annotation.ruleId) +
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

export const formatHumanReport = (report: Report, paint: Paint = plain): string => {
  const issues = buildIssueGroups(report.annotations);
  const lines = [
    ...report.rejected.map((each) =>
      wrap(`${paint(each.file, "red")}: ${each.reason}`, "  ", "    "),
    ),
    ...issues.map((places) => formatHumanIssue(report, places, paint)),
  ];

  const designsRead = `${report.designCount} design${report.designCount === 1 ? "" : "s"} read.`;
  const counted =
    report.annotations.length === 0 && report.rejected.length === 0
      ? "Nothing to report."
      : `${issues.length} issue${issues.length === 1 ? "" : "s"}` +
        (report.rejected.length === 0
          ? ""
          : `, ${report.rejected.length} file${report.rejected.length === 1 ? "" : "s"} not checked`);

  // The three versions on every run, because the first question a red pipeline
  // raises is whether the design got worse or the rules got stricter.
  const stamp = `kzkt ${report.versions.engine}  registry ${report.versions.registry}  rules ${report.versions.rules}`;

  return [
    ...lines,
    ...(lines.length === 0 ? [] : [""]),
    `${designsRead} ${counted}`,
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

/** `::error file=…,line=…::message` — what Actions turns into an annotation. */
export const formatGithubReport = (report: Report): string =>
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
        formatReportOnlyNote(report, each.ruleId) +
        (each.profile === undefined ? "" : ` [profile: ${each.profile}]`);
      return `::${GITHUB_LEVEL[each.severity]} ${where}::${toCommandData(body)}`;
    }),
    `kzkt: ${report.designCount} design${report.designCount === 1 ? "" : "s"} read.`,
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
            ruleId: "kzkt.unreadable",
            level: "error",
            message: { text: each.reason },
            locations: [{ physicalLocation: { artifactLocation: { uri: each.file } } }],
          })),
          ...report.annotations.map((each) => ({
            ruleId: each.ruleId,
            level: SARIF_LEVEL[each.severity],
            message: {
              text:
                each.message +
                formatAlsoFailing(each) +
                formatReportOnlyNote(report, each.ruleId) +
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
          })),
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
): string => {
  if (format === "sarif") return formatSarifReport(report);
  if (format === "github") return formatGithubReport(report);
  return formatHumanReport(report, paint);
};

/** What the outcome of a whole run is, before a threshold is applied. */
export const toReport = (
  outcomes: readonly CheckResult[],
  positionsFor: (designPath: string) => PositionMap | undefined,
  versions: ReportVersions,
  reportOnly: readonly string[] = [],
): Report => ({
  annotations: outcomes.flatMap((outcome) => {
    if (outcome.kind !== "checked") return [];
    const { designPath } = outcome.design;
    // A migrated file has no positions to point at, and says so at
    // file level rather than guessing — FORMAT §8.4.
    const positions = outcome.migrated ? undefined : positionsFor(designPath);
    // The findings arrive errors first, and a note on the text of the file goes after them.
    return [
      ...outcome.profiles.flatMap((each) =>
        each.findings.flatMap((finding) =>
          annotations(finding, designPath, positions, each.profile, (nodeId) =>
            outcome.getNodeName(nodeId),
          ),
        ),
      ),
      ...outcome.slips.map((slip) => buildSlipAnnotation(slip, designPath, positions)),
    ];
  }),
  rejected: outcomes.flatMap((outcome) =>
    outcome.kind === "checked" ? [] : [{ file: outcome.design.designPath, reason: outcome.reason }],
  ),
  designCount: outcomes.length,
  versions,
  reportOnly,
});
