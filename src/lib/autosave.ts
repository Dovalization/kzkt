import { del, get, set } from "idb-keyval";
import { z } from "zod";

import { findIntegrityProblems } from "@/engine/design-integrity";
import { Design, WorkloadSpec } from "@/engine/schema";

import type { ComponentDef } from "@/engine/schema";
import type { CanvasMode } from "@/lib/canvas-mode";
import type { DesignStore } from "@/store/design-store";

/**
 * Local-first persistence.
 *
 * Unconditional, with no auth check anywhere on this path. This is the save
 * that has to work signed out, offline, and in a fresh clone with no OAuth app
 * registered — the cloud is the enhancement, and building it the other way
 * round is how "local-first" quietly becomes "local fallback".
 */

const DRAFT_SLOT = "sdc:design";

/**
 * What a slot holds: the document, which is the design AND the workload.
 *
 * The workload is deliberately not part of the Design (invariant 4) and is not
 * derivable from one either, so storage has to carry both or lose one. It lost
 * one — this path persisted `state.design` alone. Invisible while the workload
 * was always `createDefaultWorkload`, and silent data loss the moment a traffic
 * class is something anyone can author.
 */
const StoredDocument = z.object({
  design: Design,
  workload: WorkloadSpec.optional(),
});
export type StoredDocument = z.infer<typeof StoredDocument>;

/**
 * Slots written before the workload was stored hold a bare `Design`.
 *
 * A union rather than a version field, because the two shapes are already
 * self-describing: a design has `schema: "sdc/design@1"` at its root and the
 * wrapper does not. Adding a version to distinguish them would be storing an
 * answer the data already gives.
 */
const StoredPayload = z.union([
  StoredDocument,
  Design.transform((design): StoredDocument => ({ design })),
]);

/**
 * One slot per document, not one slot for "the design".
 *
 * They shared a key until the browser caught it: opening a cloud design wrote
 * over the anonymous draft, and going back to `/` then showed the cloud design
 * *as* your draft. Two documents, one key, and the second one silently ate the
 * first — which is the failure the two paths were meant to be distinct to
 * avoid, so a green build and a passing suite proved nothing here.
 *
 * A scenario gets its own namespace for the same reason and one of its own: it
 * is neither the draft nor a saved design, and the work you do inside one has
 * to survive leaving and coming back without being the thing `/draft` shows.
 */
export function documentSlot(canvas: CanvasMode): string {
  switch (canvas.mode) {
    case "draft":
      return DRAFT_SLOT;
    case "design":
      return `sdc:design:${canvas.design.id}`;
    case "scenario":
      return `sdc:scenario:${canvas.scenarioId}`;
  }
}

/**
 * Where a stored design goes when it cannot be opened. Refusing to load is
 * right; deleting someone's work because the registry moved underneath it is
 * not, and the two are easy to conflate.
 */
const quarantineSlot = (slot: string) => `${slot}:rejected`;

const DEBOUNCE_MS = 500;

export interface AutosaveOptions {
  debounceMs?: number;
}

/**
 * Persist the store's document, debounced, and return a function that stops.
 *
 * Subscribed to the store directly rather than through a component. The
 * renderer already subscribes outside React so drags stay at 60Hz, and routing
 * a background write through a render pass would couple persistence to
 * something it has nothing to do with.
 *
 * Stopping flushes rather than cancelling. The pending write is the last 500ms
 * of someone's work, and a teardown is exactly when it is most likely to be
 * the only copy.
 */
export function startAutosave(
  store: DesignStore,
  slot: string,
  options: AutosaveOptions = {},
): () => void {
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS;

  // The one piece of mutable state here, isolated behind a const-owned object.
  const pending: { timer: ReturnType<typeof setTimeout> | null; document: StoredDocument | null } =
    {
      timer: null,
      document: null,
    };

  const flush = () => {
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = null;

    const storedDocument = pending.document;
    pending.document = null;
    if (!storedDocument) return;

    void set(slot, storedDocument);
  };

  const unsubscribe = store.subscribe((state, previous) => {
    // Undo, redo and dispatch all replace the design object, and `setWorkload`
    // replaces the workload — nothing else in the store is persisted, so
    // identity on those two is the whole test.
    //
    // The workload belongs here even though it is not undoable: not losing it
    // and being able to reverse it are different guarantees, and the traffic
    // slider is the precedent for having the first without the second.
    if (state.design === previous.design && state.workload === previous.workload) return;

    pending.document = { design: state.design, workload: state.workload };
    if (pending.timer !== null) clearTimeout(pending.timer);
    pending.timer = setTimeout(flush, debounceMs);
  });

  return () => {
    flush();
    unsubscribe();
  };
}

const quarantine = async (slot: string, stored: unknown, reason: string): Promise<null> => {
  const rejected = quarantineSlot(slot);
  console.warn(`Refused the design in \`${slot}\` and moved it to \`${rejected}\` — ${reason}`);
  await set(rejected, stored);
  await del(slot);
  return null;
};

/**
 * The document last stored in this slot, or null.
 *
 * What comes back is untrusted: an older schema, a half-written record, or a
 * design naming a component the registry has since dropped. So it is parsed and
 * checked on the way out, the same way `lib/designs.ts` treats a database row —
 * nothing about storage guarantees what was put in is still valid.
 *
 * A workload whose `source` no longer names a node is NOT rejected here. It is
 * a dangling reference in the traffic model rather than in the document, the
 * store re-points it on `load`, and refusing to open someone's design over it
 * would trade a repairable reference for lost work.
 */
export async function restoreDocument(
  slot: string,
  components: ReadonlyMap<string, ComponentDef>,
): Promise<StoredDocument | null> {
  const stored = await get(slot);
  // `=== undefined` and not `!stored`, which is the one place in this file the
  // distinction bites: a stored `null` or `0` is a corrupt record, not an empty
  // slot, and it has to reach the parse below so it gets quarantined rather
  // than silently read as "nothing saved yet".
  if (stored === undefined) return null;

  const parsed = StoredPayload.safeParse(stored);
  if (!parsed.success) return quarantine(slot, stored, "it no longer matches the design schema");

  const problems = findIntegrityProblems(parsed.data.design, components);
  if (problems.length > 0) {
    const detail = problems.map((problem) => `${problem.subject}: ${problem.detail}`).join("; ");
    return quarantine(slot, stored, detail);
  }

  return parsed.data;
}
