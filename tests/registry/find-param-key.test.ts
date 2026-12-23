import { type ComponentDefinition, findParamKeyFor, SolverField } from "kzkt/registry/component";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { parseComponentFile } from "kzkt/registry/yaml";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The solver's copy of the lookup did not require `spec.kind === "number"`, and the design fix's
 * copy did. The merged function keeps the condition, because only a number param may declare
 * `affects`. This is the looser copy, kept here to show that the condition drops nothing.
 */
const looseCopy = (component: ComponentDefinition | undefined, field: SolverField) =>
  component?.params?.find((param) => param.affects?.includes(field))?.key;

describe("which param feeds a solver field", () => {
  it("is the same with and without the number condition on every shipped component and every solver field", () => {
    const disagreements = [...COMPONENT_REGISTRY.values()].flatMap((component) =>
      SolverField.options
        .filter((field) => findParamKeyFor(component, field) !== looseCopy(component, field))
        .map((field) => `${component.id}.${field}`),
    );
    expect(disagreements).toEqual([]);
  });

  it("cannot differ for a component that loads, because only a number param may declare `affects`", () => {
    const file = join(
      import.meta.dirname,
      "..",
      "fixtures",
      "broken",
      "affects-on-text-param.yaml",
    );
    expect(() => parseComponentFile(readFileSync(file, "utf8"), file)).toThrow(
      /only a number param/,
    );
  });
});
