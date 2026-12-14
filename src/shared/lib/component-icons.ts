import type { Archetype, ComponentDefinition } from "kzkt/registry/component";

/**
 * Which mark a component type wears, as a NAME rather than a drawing.
 *
 * The decision lives here because it is made once and drawn twice. The board
 * needs geometry — Pixi cannot mount a React component — and the frame needs a
 * React component, since HTML cannot mount a `Graphics`.
 */

/**
 * The marks a component type can wear.
 *
 * A union rather than `string`, so the two bindings are exhaustive rather than
 * hopeful. Every name here exists in both `lucide` and `lucide-react` — same
 * project, same set, different packaging.
 */
export type TypeIconName =
  | "users"
  | "cloud"
  | "server"
  | "database"
  | "database-zap"
  | "layers"
  | "radio"
  | "boxes"
  | "plug";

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

/**
 * What the registry's own `icon` field names.
 *
 * Consulted first so the field means something, and backed by archetype so it
 * cannot leave a node blank: `icon` is a free string, and a contributor writing
 * `icon: elasticsearch` should still get the mark for whatever archetype they
 * picked.
 */
const ICON_ALIAS: Record<string, TypeIconName> = {
  users: "users",
  client: "users",
  cloud: "cloud",
  proxy: "cloud",
  server: "server",
  service: "server",
  database: "database",
  datastore: "database",
  cache: "database-zap",
  "database-zap": "database-zap",
  queue: "layers",
  layers: "layers",
  stream: "radio",
  radio: "radio",
  boxes: "boxes",
  plug: "plug",
};

/** The registry's `icon` if it names one, and the archetype's mark otherwise. */
export const typeIconName = (
  component: Pick<ComponentDefinition, "icon" | "archetype">,
): TypeIconName => ICON_ALIAS[component.icon ?? ""] ?? ARCHETYPE_ICON[component.archetype];
