import { parse as parseYaml } from "yaml";

import { RegistryError, validateComponent, validateRule, validateScenario } from "./validate";

import type { ComponentDefinition } from "kzkt/registry/component";
import type { Rule } from "kzkt/registry/rule";
import type { Scenario } from "kzkt/scenario/scenario";

/**
 * YAML text in, validated document out. Build-time only — `scripts/build-registry.ts`
 * and the corpus tests are the callers.
 *
 * The browser never reaches this file, which is the point: the build emits
 * already-parsed documents, so the ~40KB YAML parser stays out of the client
 * bundle. Zod still runs at runtime, so validation is not being skipped — only
 * the text-to-document step is precomputed.
 */

/**
 * YAML syntax errors and schema violations are different failures and deserve
 * different messages, so the YAML step is split out rather than folded into a
 * single try around both.
 */
export const parseYamlDocument = (text: string, filename: string): unknown => {
  try {
    return parseYaml(text);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new RegistryError(filename, `  (yaml)\n    ${message}`);
  }
};

/**
 * Pure — takes text, returns a value or throws. Kept as one call so the failure
 * paths are testable without putting a deliberately broken file inside
 * `registry/`, which is also the corpus and has to stay valid.
 */
export const parseComponentFile = (text: string, filename: string): ComponentDefinition =>
  validateComponent(parseYamlDocument(text, filename), filename);

export const parseRuleFile = (text: string, filename: string): Rule =>
  validateRule(parseYamlDocument(text, filename), filename);

export const parseScenarioFile = (text: string, filename: string): Scenario =>
  validateScenario(parseYamlDocument(text, filename), filename);
