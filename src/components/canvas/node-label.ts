import type { ComponentDef, Scene } from "@/engine/schema";

/**
 * What to call a node on screen: its own label, then what the registry calls
 * it, and only then a truncated id.
 *
 * Nodes are unlabelled until someone renames one, so the registry name is what
 * a panel shows most of the time and the id is a last resort — "4badaa52 ·
 * +99.9% errors" names nothing a reader can find on the board.
 *
 * The registry arrives as an argument rather than being imported, the same way
 * it does for `solve`, `ruleContext` and `findIntegrityProblems`. Anything
 * naming nodes can then be driven from a fixture.
 */
export const nodeLabel = (
  nodeId: string,
  scene: Scene,
  components: ReadonlyMap<string, ComponentDef>,
): string => {
  const node = scene.nodes.find((each) => each.id === nodeId);
  if (node?.label) return node.label;

  return components.get(node?.component ?? "")?.name ?? nodeId.slice(0, 8);
};
