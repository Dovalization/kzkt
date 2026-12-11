import { type Paint, plain, SEVERITY_TONE, wrap } from "./terminal";

import type { CheckResult } from "./check";
import type { PositionMap } from "kzkt/design/format/positions";
import type { Severity } from "kzkt/registry/rule";
import type { Finding, FindingSubject } from "kzkt/simulation/output";

/**
 * Three ways to say the same thing: to a person, to GitHub, to any tool.
 *
 * **The machine-readable one is SARIF**, not a shape of our own. It is the
 * OASIS static-analysis interchange format, GitHub's code scanning ingests it
 * natively, and every existing SARIF consumer works on day one. A JSON shape of
 * our own would have become API the moment it shipped, to be carried for a year
 * past the first regret.
 *
 * The cost is real and accepted: SARIF is built for source ranges and a KZKT
 * finding names a graph subject. An edge maps onto a location well enough — the
 * format's position map gives it a block to point at — and a finding about a
 * whole design has no range at all. It annotates at file level rather than
 * borrowing a line, because inventing a location for a claim that has none is
 * how line numbers stop being trusted.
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
}

export interface Report {
  annotations: readonly Annotation[];
  /** Files that could not be read or did not hold together. */
  rejected: readonly { file: string; reason: string }[];
  versions: ReportVersions;
  /**
   * Rules that are new in this version of the engine: reported, and not counted against
   * `failOn` until the next version. Absent means none. `Rule.introducedIn`.
   */
  reportOnly?: readonly string[];
}

/**
 * Where a subject sits in the file.
 *
 * `nodes.<id>` and `edges.<id>` are the paths the format's position map is
 * keyed by, so this is a lookup rather than a search. Absent when the document
 * was migrated — the positions described a file that no longer exists in that
 * form, and §8.4 drops them rather than carrying them approximately.
 */
const getLineNumber = (
  subject: FindingSubject,
  positions: PositionMap | undefined,
): number | undefined =>
  positions?.get(`${subject.kind === "node" ? "nodes" : "edges"}.${subject.id}`)?.line;

/**
 * One annotation per SUBJECT, matching how the Issues panel already files them.
 * A finding naming three nodes is three places a user has to look.
 */
export const annotations = (
  finding: Finding,
  file: string,
  positions: PositionMap | undefined,
  profile: string | undefined,
): Annotation[] => {
  const shared = {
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

/**
 * What a finding from a rule new in this version says after its message, in every format — so a
 * green build that reports a warning explains itself.
 */
const formatReportOnlyNote = (report: Report, ruleId: string): string =>
  (report.reportOnly ?? []).includes(ruleId)
    ? ` — new in kzkt ${report.versions.engine}, reported and not blocking`
    : "";

// ── human ──

const formatPlace = (annotation: Annotation): string =>
  annotation.line === undefined ? annotation.file : `${annotation.file}:${annotation.line}`;

/** The severity and the place on one line, the claim wrapped under it. */
const formatHumanFinding = (report: Report, annotation: Annotation, paint: Paint): string => {
  const severity = annotation.severity.padEnd(5);
  const indent = " ".repeat(2 + severity.length + 2);
  const claim =
    `${annotation.message} ${paint(`(${annotation.ruleId})`, "dim")}` +
    formatReportOnlyNote(report, annotation.ruleId) +
    (annotation.profile === undefined ? "" : ` [${annotation.profile}]`);
  return [
    `  ${paint(severity, SEVERITY_TONE[annotation.severity])}  ${formatPlace(annotation)}`,
    wrap(claim, indent),
  ].join("\n");
};

export const formatHumanReport = (report: Report, paint: Paint = plain): string => {
  const lines = [
    ...report.rejected.map((each) =>
      wrap(`${paint(each.file, "red")}: ${each.reason}`, "  ", "    "),
    ),
    ...report.annotations.map((each) => formatHumanFinding(report, each, paint)),
  ];

  const counted =
    report.annotations.length === 0 && report.rejected.length === 0
      ? "Nothing to report."
      : `${report.annotations.length} finding${report.annotations.length === 1 ? "" : "s"}` +
        (report.rejected.length === 0
          ? ""
          : `, ${report.rejected.length} file${report.rejected.length === 1 ? "" : "s"} not checked`);

  // The three versions on every run, because the first question a red pipeline
  // raises is whether the design got worse or the rules got stricter.
  const stamp = `kzkt ${report.versions.engine}  registry ${report.versions.registry}  rules ${report.versions.rules}`;

  return [...lines, ...(lines.length === 0 ? [] : [""]), counted, paint(stamp, "dim"), ""].join(
    "\n",
  );
};

// ── GitHub workflow commands ──

const GITHUB_LEVEL: Record<Severity, string> = {
  error: "error",
  warn: "warning",
  info: "notice",
};

/** `::error file=…,line=…::message` — what Actions turns into an annotation. */
export const formatGithubReport = (report: Report): string =>
  [
    ...report.rejected.map((each) => `::error file=${each.file}::${each.reason}`),
    ...report.annotations.map((each) => {
      const where = [
        `file=${each.file}`,
        ...(each.line === undefined ? [] : [`line=${each.line.toString()}`]),
        `title=${each.title}`,
      ].join(",");
      const body =
        `${each.message} (${each.ruleId})` +
        formatReportOnlyNote(report, each.ruleId) +
        (each.profile === undefined ? "" : ` [profile: ${each.profile}]`);
      // Actions treats a raw newline as the end of the command.
      return `::${GITHUB_LEVEL[each.severity]} ${where}::${body.replaceAll("\n", "%0A")}`;
    }),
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
            informationUri: "https://github.com/kzkt/kzkt",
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
  annotations: outcomes.flatMap((outcome) =>
    outcome.kind !== "checked"
      ? []
      : outcome.profiles.flatMap((each) =>
          each.findings.flatMap((finding) =>
            annotations(
              finding,
              outcome.design.designPath,
              // A migrated file has no positions to point at, and says so at
              // file level rather than guessing — FORMAT §8.4.
              outcome.migrated ? undefined : positionsFor(outcome.design.designPath),
              each.profile,
            ),
          ),
        ),
  ),
  rejected: outcomes.flatMap((outcome) =>
    outcome.kind === "checked" ? [] : [{ file: outcome.design.designPath, reason: outcome.reason }],
  ),
  versions,
  reportOnly,
});
