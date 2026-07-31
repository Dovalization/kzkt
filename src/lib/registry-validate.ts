import { type z } from "zod";

import { ComponentDef } from "@/engine/schema";

/**
 * The registry trust boundary.
 *
 * Components are data, not code — the engine hardcodes none of them, so this is
 * the only place a `ComponentDef` enters the process. Everything downstream may
 * assume a parsed `ComponentDef` is valid, because nothing else can produce one.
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

export const validateComponent = (document: unknown, filename: string): ComponentDef => {
  const result = ComponentDef.safeParse(document);

  if (!result.success) {
    throw new RegistryError(filename, result.error.issues.map(formatIssue).join("\n"));
  }

  return result.data;
};

/**
 * Ids are how scenes name components, so a collision is not a merge conflict to
 * resolve later — it makes a scene ambiguous.
 */
export const indexById = (components: ComponentDef[]): Map<string, ComponentDef> =>
  components.reduce((registry, component) => {
    if (registry.has(component.id)) {
      throw new Error(
        `registry/components: duplicate component id "${component.id}" — ids are how scenes name components, so they have to be unique`,
      );
    }

    return registry.set(component.id, component);
  }, new Map<string, ComponentDef>());
