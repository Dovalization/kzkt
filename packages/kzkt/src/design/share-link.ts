import { RegistrySnapshot } from "kzkt/registry/component";
import { WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

import { Design } from "./design";

/**
 * Storage is sparse and needs the registry; a share link is an EXPORT, so it
 * dense-resolves the capacity actually used and reproduces with no
 * infrastructure. The alternative — hosting every past registry version — is a
 * permanent operational burden for a benefit recipients do not want.
 *
 * **Decided and unbuilt** (`docs/MILESTONE-9.md`). Nothing encodes or decodes
 * this yet, and it carries no integrity field: the one it used to declare was
 * never verified, which reads as protection while being none.
 */
export const ShareBundle = z.object({
  schema: z.literal("sdc/share@1"),
  design: Design,
  workload: WorkloadInput,
  registrySnapshot: RegistrySnapshot,
  createdAt: z.string(),
});
export type ShareBundle = z.infer<typeof ShareBundle>;
