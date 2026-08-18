import { Waypoints } from "lucide-react";

/**
 * The marks the app uses for its own nouns, named once.
 *
 * Not a re-export for its own sake: the point is that a design wears the same
 * icon in the list, in a confirmation, and anywhere else it is named, without
 * each call site picking from lucide independently. Renaming the concept, or
 * changing the mark, is then one edit rather than a search.
 *
 * Deliberately separate from `render/type-icons.ts`, which is the BOARD's
 * vocabulary — the archetypes a node can be, as raw geometry for Pixi. These
 * are React components for the frame, and they name documents and screens
 * rather than components on a canvas.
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
