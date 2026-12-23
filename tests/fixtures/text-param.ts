import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * The corpus with a free-text param on one component. No component in the corpus declares one
 * since a node's notes became a field of the node, and the path for such a param is still the
 * engine's to keep away from the solver and the rules.
 */
export const withTextParamOn = (
  registry: ReadonlyMap<string, ComponentDefinition>,
  componentId: string,
): ReadonlyMap<string, ComponentDefinition> => {
  const component = registry.get(componentId);
  if (!component) throw new Error(`the corpus no longer has ${componentId}`);

  return new Map(registry).set(componentId, {
    ...component,
    params: [
      ...component.params,
      { key: "notes", label: "Implementation notes", kind: "text", multiline: true },
    ],
  });
};
