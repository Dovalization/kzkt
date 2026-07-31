import { parse as parseYaml } from "yaml";
import { type z } from "zod";

import { ComponentDef } from "@/state/schema";

/**
 * Loading the registry.
 *
 * Components are data, not code — the engine hardcodes none of them, so this is
 * the only place a `ComponentDef` enters the process. That makes it a trust
 * boundary: everything downstream may assume a parsed `ComponentDef` is valid,
 * because nothing else can produce one.
 *
 * A malformed file fails here, loudly, naming the file and the field. It does
 * not fail lazily at solve time with a NaN three layers away from its cause.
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

/**
 * Parse one component file. Pure — takes text, returns a value or throws.
 *
 * Kept separate from the glob below so the failure paths are testable without
 * putting a deliberately broken file inside `registry/`, which is also the
 * corpus and has to stay valid.
 */
export const parseComponentFile = (text: string, filename: string): ComponentDef => {
  const document = parseDocument(text, filename);
  const result = ComponentDef.safeParse(document);

  if (!result.success) {
    throw new RegistryError(filename, result.error.issues.map(formatIssue).join("\n"));
  }

  return result.data;
};

/**
 * YAML syntax errors and schema violations are different failures and deserve
 * different messages, so the YAML step is split out rather than folded into a
 * single try around both.
 */
const parseDocument = (text: string, filename: string): unknown => {
  try {
    return parseYaml(text);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new RegistryError(filename, `  (yaml)\n    ${message}`);
  }
};

/**
 * Vite inlines these at build time, so there is no runtime fetch and no async
 * boot. Vitest inherits the same resolution, which is what lets the corpus test
 * exercise this loader rather than re-implementing it.
 */
const componentFiles = import.meta.glob<string>("../../registry/components/*.yaml", {
  eager: true,
  query: "?raw",
  import: "default",
});

const basename = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

export const loadComponentRegistry = (): Map<string, ComponentDef> =>
  Object.entries(componentFiles)
    .map(([path, text]) => parseComponentFile(text, `registry/components/${basename(path)}`))
    .reduce((registry, component) => {
      const existing = registry.get(component.id);

      if (existing) {
        throw new Error(
          `registry/components: duplicate component id "${component.id}" — ids are how scenes name components, so they have to be unique`,
        );
      }

      return registry.set(component.id, component);
    }, new Map<string, ComponentDef>());
