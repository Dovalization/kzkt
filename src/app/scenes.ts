import type { Design } from "kzkt/design/design";
import type { HistoryEntry } from "kzkt/design/history";
import type { WorkloadSpec } from "kzkt/simulation/workload";

/**
 * The scenes, and where each one lives.
 *
 * A scene is a screen you are on. There are three now — `docs/MILESTONE-9.md`
 * removed `"draft"` along with the local-only canvas it named, since every
 * document lives in Postgres and there is no signed-out mode. The App Router
 * is the manager that switches between the ones that remain — this module is
 * what it switches *between*: the names, the payload each carries, and the
 * one table of routes they answer to.
 *
 * `Scene` used to be the name of the document the user draws. That is a
 * `Design` now, for the reason this file exists: a scene is where you are, not
 * what you made. `docs/SCHEMA.md` records the swap.
 */

/**
 * A design opened from the cloud: the row's id, and the document to start from.
 *
 * The workload is absent for a design saved before it was stored, not for one
 * that has none — every solve needs a workload, so the provider supplies a
 * default rather than treating this as an empty traffic model.
 */
export interface OpenDesign {
  id: string;
  design: Design;
  workload?: WorkloadSpec | undefined;
  /**
   * A window of the design's persisted history, and the design it starts from
   * (`docs/MILESTONE-16.md`). Absent for a design nobody has edited since the
   * log existed — there is nothing to seed, and the store starts its own.
   *
   * A window rather than the whole log because the store copies `history` on
   * every dispatch; the panel pages the rest from the server.
   */
  history?: DesignHistorySeed | undefined;
}

/** What `historyWindow` hands the client, flattened for the RSC boundary. */
export interface DesignHistorySeed {
  base: Design;
  basePosition: number;
  entries: HistoryEntry[];
}

/**
 * A scenario arrives as an id rather than the document, because the registry is
 * bundled into the client too (invariant 12) — the provider looks it up rather
 * than having it serialised across the server boundary on every navigation.
 */
export type Scene =
  | { name: "menu" }
  | { name: "scenario"; scenarioId: string }
  | { name: "design"; design: OpenDesign };

/**
 * The two that are a canvas. `menu` is the one that is not, and saying so in
 * the type is what stops `Workspace` being handed a screen it cannot draw.
 */
export type CanvasScene = Exclude<Scene, { name: "menu" }>;

/**
 * Every route in the app, in one place.
 *
 * Ids rather than a whole `Scene`, because linking somewhere needs less than
 * rendering it does — a design list has summaries, not documents, and would
 * otherwise have to build a scene it is not going to draw.
 */
export const sceneHref = {
  menu: () => "/",
  scenarios: () => "/scenarios",
  scenario: (scenarioId: string) => `/scenarios/${scenarioId}`,
  designs: () => "/designs",
  design: (designId: string) => `/designs/${designId}`,
  connections: () => "/connections",
  connect: (gitProvider: string, host?: string) =>
    host === undefined
      ? `/connect/${gitProvider}`
      : `/connect/${gitProvider}?host=${encodeURIComponent(host)}`,
} as const;
