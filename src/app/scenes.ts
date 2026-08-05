import type { Design, WorkloadSpec } from "@/engine/schema";

/**
 * The scenes, and where each one lives.
 *
 * A scene is a screen you are on. There are four, and the App Router is the
 * manager that switches between them — this module is what it switches
 * *between*: the names, the payload each carries, and the one table of routes
 * they answer to.
 *
 * `Scene` used to be the name of the document the user draws. That is a
 * `Design` now, for the reason this file exists: a scene is where you are, not
 * what you made. `docs/SCHEMA.md` records the swap.
 *
 * In `app/` rather than `lib/` because a scene IS a route, and routes are what
 * `app/` is. It sat in `lib/` only so `autosave` could import `CanvasScene` for
 * `autosaveSlot` — and that dependency ran the wrong way: `lib/` is
 * infrastructure, and infrastructure should not know the app's screens.
 * `autosaveSlot` came here with the type, and `autosave` now takes a slot
 * string like everything else in it already did.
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
}

/**
 * A scenario arrives as an id rather than the document, because the registry is
 * bundled into the client too (invariant 12) — the provider looks it up rather
 * than having it serialised across the server boundary on every navigation.
 */
export type Scene =
  | { name: "menu" }
  | { name: "draft" }
  | { name: "scenario"; scenarioId: string }
  | { name: "design"; design: OpenDesign };

/**
 * The three that are a canvas. `menu` is the one that is not, and saying so in
 * the type is what stops `Workspace` being handed a screen it cannot draw.
 *
 * They differ in more than provenance: a draft belongs to the browser, a design
 * to an account, a scenario to the registry — so they seed differently, key
 * different autosave slots, and answer "is this yours to save" differently.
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
  draft: () => "/draft",
  scenarios: () => "/scenarios",
  scenario: (scenarioId: string) => `/scenarios/${scenarioId}`,
  designs: () => "/designs",
  design: (designId: string) => `/designs/${designId}`,
} as const;

/** The draft's slot. Every other scene keys off an id; this one is the singleton. */
const DRAFT_SLOT = "sdc:design";

/**
 * One slot per document, not one slot for "the canvas".
 *
 * They shared a key until the browser caught it: opening a cloud design wrote
 * over the anonymous draft, and going back then showed the cloud design *as*
 * your draft. Two documents, one key, and the second silently ate the first.
 *
 * A scenario namespaces apart from both for that reason and one of its own: the
 * work you do inside a problem has to survive leaving and coming back without
 * being what `/draft` shows.
 */
/**
 * Where a scenario's submitted attempts live.
 *
 * Beside `autosaveSlot` because it is the same kind of thing — a name this app
 * gives a key — and apart from it because the two have different lifetimes. The
 * work in progress is overwritten every few seconds; an attempt is never
 * overwritten at all. One key holding both would make every debounced save a
 * rewrite of the whole history.
 *
 * Takes the scenario id rather than a `CanvasScene`: only a scenario has
 * attempts, so a function taking the wider type would have two arms that cannot
 * happen.
 */
export function attemptsSlot(scenarioId: string): string {
  return `sdc:attempts:${scenarioId}`;
}

export function autosaveSlot(scene: CanvasScene): string {
  switch (scene.name) {
    case "draft":
      return DRAFT_SLOT;
    case "design":
      return `sdc:design:${scene.design.id}`;
    case "scenario":
      return `sdc:scenario:${scene.scenarioId}`;
  }
}
