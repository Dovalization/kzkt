import type { Design, WorkloadSpec } from "@/engine/schema";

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
 * Where the canvas got its document, as three cases rather than a nullable one.
 *
 * They differ in more than provenance. A draft belongs to the browser, a design
 * belongs to an account, and a scenario belongs to the registry — so they seed
 * differently, autosave to different slots, and answer "is this yours to save"
 * differently. `design?: OpenDesign | undefined` said only "cloud or not", and
 * a scenario is neither.
 *
 * A scenario arrives as an id, not the document: the registry is bundled into
 * the client (invariant 12), so the provider looks it up rather than having it
 * serialised across the server boundary on every navigation.
 *
 * Here in `lib/` rather than beside the provider because `autosave` keys a slot
 * off it, and `lib/` must not import from `components/`.
 */
export type CanvasMode =
  | { mode: "draft" }
  | { mode: "design"; design: OpenDesign }
  | { mode: "scenario"; scenarioId: string };
