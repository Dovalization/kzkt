/**
 * Transitional shim. Delete when nothing imports `@/engine/schema` any more.
 *
 * The kernel moved to `@/shared/primitives`; 68 files import it through this
 * folder's barrel, and rewriting all of them in the same commit that moves the
 * file would make one change unreviewable and one bisect useless. So the
 * barrel keeps working while its importers migrate in batches, and this file
 * goes when the last one does.
 */
export * from "@/shared/primitives";
