/**
 * What a consumer gets by importing `kzkt`.
 *
 * Deliberately small: the handful a stranger needs to run the engine over a
 * design they read themselves, plus the three versions that make a result
 * attributable.
 *
 * **This is the whole published surface.** The subpaths the app imports by —
 * `kzkt/design/design`, `kzkt/simulation/solver`, 58 of them — are a workspace
 * mechanism rather than an API: they map onto `src`, which the tarball does not
 * ship, and republishing them would make every internal module public on a
 * package whose curated surface is this file. `publishConfig.exports` narrows to
 * `.` at publish time; `tests/cli/package-manifest.test.ts` holds the two apart.
 */
export { Design } from "./design/design";
export { claimsToBeADesign, discoverDesigns } from "./design/format/discover";
export { fromDesignDocument, toDesignDocument, toWorkload } from "./design/format/document";
export { FormatError, UnsupportedVersionError } from "./design/format/errors";
export { parseDesignText, toDesignText } from "./design/format/text";
export { findIntegrityProblems } from "./design/integrity";
export type { ComponentDefinition } from "./registry/component";
export {
  COMPONENT_REGISTRY,
  REGISTRY_VERSION,
  RULES,
  RULES_VERSION,
  SCENARIOS,
} from "./registry/loader";
export type { Rule, Severity } from "./registry/rule";
export type { Finding, FindingSubject, SolveInput, SolveResult } from "./simulation/output";
export { buildRuleContext as ruleContext } from "./simulation/rules/context";
export { collectFindings } from "./simulation/rules/findings-pipeline";
export { solve } from "./simulation/solver";
export { WorkloadInput } from "./simulation/workload";
