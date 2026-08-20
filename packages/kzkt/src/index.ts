/**
 * What a consumer gets by importing `kzkt`.
 *
 * Deliberately small. Everything else is reachable by subpath — `kzkt/design/design`,
 * `kzkt/simulation/solver` — which is how the app has used it since the package
 * existed. This entry point names the handful a stranger needs to run the engine
 * over a design they read themselves, and the three versions that make a result
 * attributable.
 */
export { Design } from "./design/design";
export { claimsToBeADesign, discoverDesigns } from "./design/format/discover";
export {
  fromDesignDocument,
  fromWorkloadDocument,
  toDesignDocument,
  toLayoutDocument,
  toWorkloadDocument,
} from "./design/format/document";
export { FormatError, UnsupportedVersionError } from "./design/format/errors";
export {
  parseDesignText,
  parseLayoutText,
  parseWorkloadText,
  toDesignText,
  toLayoutText,
  toWorkloadText,
} from "./design/format/text";
export { findIntegrityProblems } from "./design/integrity";
export type { ComponentDef } from "./registry/component";
export {
  COMPONENT_REGISTRY,
  REGISTRY_VERSION,
  RULES,
  RULES_VERSION,
  SCENARIOS,
} from "./registry/loader";
export type { Rule, Severity } from "./registry/rule";
export type { Finding, FindingSubject, SolveInput, SolveResult } from "./simulation/output";
export { ruleContext } from "./simulation/rules/context";
export { collectFindings } from "./simulation/rules/findings-pipeline";
export { solve } from "./simulation/solver";
export { WorkloadSpec } from "./simulation/workload";
