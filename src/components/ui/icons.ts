import {
  Braces,
  BuildingComplex,
  ChartScatter,
  CircleDashed,
  Cloud,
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
