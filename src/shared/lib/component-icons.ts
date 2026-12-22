import type { Archetype, ComponentDefinition } from "kzkt/registry/component";

/**
 * Which mark a component type wears, as a NAME rather than a drawing.
 *
 * The decision lives here because it is made once and drawn twice. The board
 * needs geometry — Pixi cannot mount a React component — and the frame needs a
 * React component, since HTML cannot mount a `Graphics`.
 */

/**
 * The marks a component type can wear: one per archetype, and one per component in the corpus.
 *
 * A list rather than `string`, so the two bindings are exhaustive rather than hopeful. Every
 * name here exists in both `lucide` and `lucide-react` — same project, same set, different
 * packaging.
 */
const TYPE_ICON_NAMES = [
  "users",
  "cloud",
  "server",
  "database",
  "database-zap",
  "layers",
  "radio",
  "monitor-smartphone",
  "building-complex",
  "door-open",
  "earth",
  "graph-hub",
  "graph-ring",
  "messages-square",
  "hard-hat",
  "snowflake",
  "key-round",
  "braces",
  "shapes",
  "text-search",
  "chart-scatter",
  "logs",
  "megaphone",
] as const;

export type TypeIconName = (typeof TYPE_ICON_NAMES)[number];

/**
 * The mark for each archetype.
 *
 * Invariant 9 applied to appearance: a contributor picks an archetype and what
 * the node looks like follows from it, the same way its behaviour does.
 */
export const ARCHETYPE_ICON: Record<Archetype, TypeIconName> = {
  client: "users",
  proxy: "cloud",
  service: "server",
  datastore: "database",
  cache: "database-zap",
  queue: "layers",
  stream: "radio",
};

const isTypeIconName = (name: string): name is TypeIconName =>
  (TYPE_ICON_NAMES as readonly string[]).includes(name);

/**
 * The registry's `icon` if it names a mark, and the archetype's mark otherwise.
 *
 * `icon` is a free string, so a contributor writing `icon: elasticsearch` still gets the mark
 * of the archetype they picked rather than a blank node.
 */
export const typeIconName = (
  component: Pick<ComponentDefinition, "icon" | "archetype">,
): TypeIconName =>
  component.icon !== undefined && isTypeIconName(component.icon)
    ? component.icon
    : ARCHETYPE_ICON[component.archetype];
