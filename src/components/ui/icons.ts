import {
  Boxes,
  CircleDashed,
  Cloud,
  Database,
  DatabaseZap,
  Layers,
  Radio,
  Ruler,
  Server,
  Sigma,
  Users,
  Waves,
  Waypoints,
} from "lucide-react";

import type { TypeIconName } from "@/shared/lib/component-icons";
import type { NodeInstance } from "kzkt/design/design";
import type { LucideIcon } from "lucide-react";

/**
 * The marks the app uses for its own nouns, named once.
 *
 * Not a re-export for its own sake: the point is that a design wears the same
 * icon in the list, in a confirmation, and anywhere else it is named, without
 * each call site picking from lucide independently. Renaming the concept, or
 * changing the mark, is then one edit rather than a search.
 *
 * Deliberately separate from `render/type-icons.ts`, which is the BOARD's
 * vocabulary — the same archetypes, as raw geometry for Pixi. `DesignIcon`
 * below names documents and screens rather than components on a canvas;
 * `TYPE_ICON` is the frame's half of a binding the board also has.
 */

/**
 * A design: connected nodes with a path through them, which is what one is.
 *
 * Chosen partly for what it is NOT. Every archetype mark is spoken for —
 * `Users`, `Cloud`, `Server`, `Database`, `DatabaseZap`, `Layers`, `Radio`,
 * `Boxes` — and a document icon reusing one would read as "a queue" rather
 * than "a design containing one". `Network` and `ChartNetwork` were the other
 * close fits and both lean observability-dashboard, which is a neighbouring
 * product rather than this one.
 *
 * It also has to survive `size-4`, because a list row is where it appears
 * most; several denser candidates (`CircuitBoard`, `Origami`) turn to mush
 * there.
 */
export const DesignIcon = Waypoints;

/**
 * The archetype marks, as elements the frame can mount.
 *
 * The board's half of this is `TYPE_ICON_GEOMETRY`, and neither decides which
 * mark a type wears — `shared/lib/component-icons.ts` does, so the Issues panel
 * cannot start calling a cache something the card face does not. Both are keyed
 * by `TypeIconName`, so adding a mark fails to compile until both can draw it.
 */
export const TYPE_ICON: Record<TypeIconName, LucideIcon> = {
  users: Users,
  cloud: Cloud,
  server: Server,
  database: Database,
  "database-zap": DatabaseZap,
  layers: Layers,
  radio: Radio,
  boxes: Boxes,
};

/** The three things a design can say about what one of its values rests on. */
export type ProvenanceSource = NonNullable<NodeInstance["provenance"]>[string]["source"];

/**
 * Where a number came from, as a mark small enough to sit beside a field label.
 *
 * The pair has to read as a pair, because the distinction is the whole of
 * `ROADMAP.md`'s sizing claim: on registry defaults the tool reasons, and on
 * measured figures it sizes. A ruler is an observation and a sigma is a
 * calculation, which is exactly what the schema's own comment says separates
 * them — `derived` is the tool having back-computed a number from something
 * observed, and "calling that `measured` would be a lie."
 *
 * Both survive `size-3.5`, which is the constraint that ruled out the closer
 * fits. Neither collides with an archetype mark above: a provenance icon that
 * looked like a component would read as a second node on the field.
 */
export const PROVENANCE_ICON: Record<ProvenanceSource, LucideIcon> = {
  measured: Ruler,
  derived: Sigma,
  assumed: CircleDashed,
};

/**
 * The mark for a registry figure that rests on somebody's judgement.
 *
 * One icon rather than one per tier, because the user's question is whether
 * to trust the number and `rule_of_thumb` and `estimate` answer it the same
 * way; which of the two it is belongs in the tooltip. `benchmarked` and
 * `vendor_claim` get no mark at all, so the mark carries information instead of
 * decorating every field — see `confidence-mark.tsx` for why absence is the
 * safe reading here and not merely the quiet one.
 *
 * Waves for the mathematician's `≈`, which is what the figure is. It is the
 * nearest glyph lucide has: there is no tilde, `CircleDashed` reads as
 * "loading", and a `Pencil` reads as "editable" on a field that is. It does not
 * collide with an archetype mark or with either provenance mark, and it
 * survives `size-3.5`, which is the constraint that decided the other two.
 */
export const SOFT_FIGURE_ICON: LucideIcon = Waves;
