import {
  Braces,
  BuildingComplex,
  ChartScatter,
  CircleDashed,
  Cloud,
  createLucideIcon,
  Database,
  DatabaseZap,
  DoorOpen,
  Earth,
  GraphHub,
  GraphRing,
  HardHat,
  KeyRound,
  Layers,
  Logs,
  Megaphone,
  MessagesSquare,
  MonitorSmartphone,
  Radio,
  Ruler,
  Server,
  Shapes,
  Sigma,
  Snowflake,
  TextSearch,
  Users,
  WavesHorizontal,
  Waypoints,
} from "lucide-react";

import type { TypeIconName } from "@/shared/lib/component-icons";
import type { ProvenanceSource } from "kzkt/primitives";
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
 * Chosen partly for what it is NOT. Every mark in `TYPE_ICON` below is spoken
 * for, and a document icon reusing one would read as "a queue" rather than "a
 * design containing one". `Network` and `ChartNetwork` were the other
 * close fits and both lean observability-dashboard, which is a neighbouring
 * product rather than this one.
 *
 * It also has to survive `size-4`, because a list row is where it appears
 * most; several denser candidates (`CircuitBoard`, `Origami`) turn to mush
 * there.
 */
export const DesignIcon = Waypoints;

/** A node whose kind nobody is asking about: a card with a port at each side. */
export const NodeIcon = createLucideIcon("kzkt-node", [
  ["rect", { x: "5", y: "5", width: "14", height: "14", rx: "2", key: "card" }],
  ["path", { d: "M2 12h3M19 12h3", key: "ports" }],
]);

/** An edge: the step between two nodes. It has no arrowhead, because a name beside it has one. */
export const EdgeIcon = createLucideIcon("kzkt-edge", [
  ["rect", { x: "2", y: "14.5", width: "6.5", height: "6.5", rx: "1.5", key: "from" }],
  ["rect", { x: "15.5", y: "3", width: "6.5", height: "6.5", rx: "1.5", key: "to" }],
  ["path", { d: "M8.5 17.75H10a2 2 0 0 0 2-2v-7.5a2 2 0 0 1 2-2h1.5", key: "step" }],
]);

/** A route that goes back to the board's own: two ends and a straight line. */
/** The corners and sides of lucide's `square-dashed`, under a sign of our own. */
const DASHED_SQUARE: [string, Record<string, string>][] = [
  "M5 3a2 2 0 0 0-2 2",
  "M19 3a2 2 0 0 1 2 2",
  "M21 19a2 2 0 0 1-2 2",
  "M5 21a2 2 0 0 1-2-2",
  "M9 3h1",
  "M9 21h1",
  "M14 3h1",
  "M14 21h1",
  "M3 9v1",
  "M21 9v1",
  "M3 14v1",
  "M21 14v1",
].map((d) => ["path", { d, key: d }]);

/** A value that an import worked out, and not one that the file states. */
export const InferredIcon = createLucideIcon("kzkt-inferred", [
  ...DASHED_SQUARE,
  ["path", { d: "M12 8v8", key: "upright" }],
  ["path", { d: "M8 12h8", key: "across" }],
]);

/** Something in a file that an import left out. */
export const SkippedIcon = createLucideIcon("kzkt-skipped", [
  ...DASHED_SQUARE,
  ["path", { d: "M8 12h8", key: "across" }],
]);

export const ResetRouteIcon = createLucideIcon("kzkt-reset-route", [
  ["circle", { cx: "4.5", cy: "12", r: "2.5", key: "from" }],
  ["circle", { cx: "19.5", cy: "12", r: "2.5", key: "to" }],
  ["path", { d: "M7 12h10", key: "line" }],
]);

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
  "monitor-smartphone": MonitorSmartphone,
  "building-complex": BuildingComplex,
  "door-open": DoorOpen,
  earth: Earth,
  "graph-hub": GraphHub,
  "graph-ring": GraphRing,
  "messages-square": MessagesSquare,
  "hard-hat": HardHat,
  snowflake: Snowflake,
  "key-round": KeyRound,
  braces: Braces,
  shapes: Shapes,
  "text-search": TextSearch,
  "chart-scatter": ChartScatter,
  logs: Logs,
  megaphone: Megaphone,
};

export const PROVENANCE_ICON: Record<ProvenanceSource, LucideIcon> = {
  measured: Ruler,
  derived: Sigma,
  assumed: CircleDashed,
};

export const SOFT_FIGURE_ICON: LucideIcon = WavesHorizontal;
