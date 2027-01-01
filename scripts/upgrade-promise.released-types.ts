// Written by `scripts/upgrade-promise.ts` from the snapshot of kzkt 0.4.0. Do not edit.
//
// Each line names the fields that an exported type had in that release, one level deep.
// A line that does not compile: the type lost a field. Keep the field for one version.
import type { ComponentDefinition, Design, FormatError, Issue, IssueSubject, Rule, SolveInput, SolveResult, UnsupportedVersionError, WorkloadInput } from "../packages/kzkt/src/index";
import type { Has } from "./upgrade-promise";

export type ReleasedFields = [
  Has<ComponentDefinition, "archetype" | "baseline" | "canStateRateLimit" | "category" | "caveats" | "fixedReplicas" | "icon" | "id" | "inboundEdgeMode" | "params" | "ports" | "products" | "schema" | "searchTerms" | "summary" | "title">,
  Has<Design, "edges" | "groups" | "ignore" | "layout" | "meta" | "nodes" | "routes" | "scenarioId" | "title">,
  Has<FormatError, "path" | "reason">,
  Has<Issue, "alsoFailing" | "howToFix" | "meaning" | "message" | "ruleId" | "severity" | "subjects" | "title">,
  Has<IssueSubject, "id" | "kind">,
  Has<Rule, "explainsFailures" | "fix" | "howToFix" | "id" | "introducedIn" | "match" | "meaning" | "message" | "schema" | "severity" | "supersededBy" | "title">,
  Has<SolveInput, "design" | "registryVersion" | "trafficFactor" | "workload">,
  Has<SolveResult, "divergence" | "edges" | "issues" | "iterations" | "nodes" | "retryStorm" | "status" | "system">,
  Has<UnsupportedVersionError, "declared" | "path" | "reason" | "supported">,
  Has<WorkloadInput, "profiles" | "provenance" | "requestClasses" | "rps">,
];
