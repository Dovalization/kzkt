import type { Design } from "./design";

/**
 * What importing a source document produced: a design, and what could not be
 * placed on it.
 *
 * One type for both importers because the form treats them identically —
 * preview the design, list what was left out, confirm. What a `skipped` entry
 * says differs by source and each importer documents its own: Kubernetes names
 * a workload it recognised but could not map, OTel a system value it did not
 * know.
 *
 * It was `ImportedDesign`, which named the wrong thing: this is not a design,
 * it is a result carrying one, and every reader already reached through
 * `.design` to get at what that name promised.
 */
export interface ImportResult {
  design: Design;
  /** Named once each, however many times the source mentioned them. */
  skipped: string[];
}
