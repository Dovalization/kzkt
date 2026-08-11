import { z } from "zod";

import { componentDefBase } from "@/registry/component";
import { WorkloadSpec } from "@/simulation/workload";

import { Design } from "./design";

/** Only the components a design actually uses. Hundreds of bytes. */
export const RegistrySnapshot = z.record(
  z.string(),
  componentDefBase.pick({ id: true, name: true, archetype: true, capacity: true, params: true }),
);
export type RegistrySnapshot = z.infer<typeof RegistrySnapshot>;

/**
 * Storage is sparse and needs the registry. A share link is an EXPORT, so it
 * dense-resolves: the capacity actually used is embedded, and the link
 * reproduces forever with no infrastructure.
 *
 * The alternative — hosting every past registry version — is a permanent
 * operational burden for a benefit recipients don't want. If I open your link,
 * I want to see what you saw.
 *
 * `contentHash` identifies the DESIGN (see `content-hash.ts`), so it would catch
 * a link mangled in the design and not one mangled in the workload. Whole-bundle
 * integrity would be a third hash, and is open.
 *
 * **Nothing verifies it yet.** Share links are decided and unbuilt
 * (`docs/MILESTONE-9.md`), and a declared integrity check that nothing runs is
 * worse than no field at all, because it reads as protection. Whoever builds
 * the decode path either recomputes the hash and rejects a mismatch, or removes
 * this field — not neither.
 */
export const ShareBundle = z.object({
  schema: z.literal("sdc/share@1"),
  design: Design,
  workload: WorkloadSpec,
  registrySnapshot: RegistrySnapshot,
  createdAt: z.string(),
});
export type ShareBundle = z.infer<typeof ShareBundle>;

/** A recipient's copy stays pinned to the sender's defaults until they say otherwise. */
export const RegistryBinding = z.object({
  mode: z.enum(["pinned", "current"]),
  /** Present while pinned. Detaching is an explicit user action, never silent. */
  snapshot: RegistrySnapshot.optional(),
  pinnedAt: z.string().optional(),
});
export type RegistryBinding = z.infer<typeof RegistryBinding>;
