import { type z } from "zod";

import { ComponentDef, Rule } from "@/engine/schema";

/**
 * The registry trust boundary.
 *
 * Components and rules are data, not code — the engine hardcodes neither, so
 * this is the only place either one enters the process. Everything downstream
 * may assume a parsed `ComponentDef` or `Rule` is valid, because nothing else
 * can produce one.
 *
 * A malformed file fails here, loudly, naming the file and the field. It does
 * not fail lazily at solve time with a NaN three layers away from its cause.
 *
 * This module deliberately imports neither `yaml` nor the generated bundle: the
 * build script and the browser both need it, and each pulls in the other half.
 */

/**
 * One issue from one file, flattened for display.
 *
 * Zod's own formatting is shaped around a single value; ours has to lead with
 * the filename, because "which of the seven files is wrong" is the first thing
 * a contributor needs to know.
 */
const formatIssue = (issue: z.core.$ZodIssue): string => {
  const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
  return `  ${path}\n    ${issue.message}`;
};

export class RegistryError extends Error {
  constructor(filename: string, detail: string) {
    super(`${filename}\n${detail}`);
    this.name = "RegistryError";
  }
}

const validateAgainst = <T>(schema: z.ZodType<T>, document: unknown, filename: string): T => {
  const result = schema.safeParse(document);

  if (!result.success) {
    throw new RegistryError(filename, result.error.issues.map(formatIssue).join("\n"));
  }

  return result.data;
};

export const validateComponent = (document: unknown, filename: string): ComponentDef =>
  validateAgainst(ComponentDef, document, filename);

/**
 * Same gate, same failure shape. A rule is data too, and the reason it matters
 * here rather than in review is `Matcher`: a predicate that parses but cannot
 * match — an empty comparison, a matcher arm that no longer exists — produces a
 * rule that validates and then quietly never fires, which reads as coverage.
 */
export const validateRule = (document: unknown, filename: string): Rule =>
  validateAgainst(Rule, document, filename);

/**
 * Ids are how documents get named from elsewhere, so a collision is not a merge
 * conflict to resolve later — it makes the reference ambiguous. A scene names a
 * component by id; a rule's `supersededBy` names another rule the same way.
 *
 * `source` rather than a hardcoded directory, because the message is the whole
 * value here and pointing a contributor at the wrong folder wastes the message.
 */
export const indexById = <T extends { id: string }>(
  documents: T[],
  source: string,
): Map<string, T> =>
  documents.reduce((registry, document) => {
    if (registry.has(document.id)) {
      throw new Error(
        `${source}: duplicate id "${document.id}" — ids are how these get referenced, so they have to be unique`,
      );
    }

    return registry.set(document.id, document);
  }, new Map<string, T>());
