import { z } from "zod";

/**
 * `kzkt.config.yaml` — what a repository gates on.
 *
 * The split this file exists for: **the workload declares what traffic EXISTS,
 * and the config declares what we GATE on.** A `--traffic` flag was rejected
 * for that reason — a finding quoted without its factor is a misleading
 * finding, and the traffic a team blocks merges at should be reviewable like
 * everything else rather than living in a workflow argument somebody edited
 * once. `WorkloadInput.profiles` already means exactly this, so `gateProfiles`
 * names profiles rather than inventing a second way to say a number.
 *
 * `.config` in the name is deliberate: a bare kzkt.yaml sitting near the
 * `kzkt/` directories the format creates is ambiguity nobody needs.
 */

export const FailOn = z.enum(["error", "warn", "never"]);
export type FailOn = z.infer<typeof FailOn>;

export const CliConfig = z.strictObject({
  /** What blocks. Warnings still annotate below the threshold — see `check.ts`. */
  failOn: FailOn.optional(),
  /**
   * Rule ids the gate does not fail on. They are still reported.
   *
   * Rule-level only. Per-finding suppression is what every linter eventually
   * grows and what every linter's first attempt gets wrong: it wants a
   * justification field, an expiry story and a review conversation, and the
   * subject it would name here is a UUID that breaks silently when a node is
   * recreated. Real usage says whether the need is per-finding or merely
   * per-rule-per-directory, and the second is far cheaper to build.
   */
  ignore: z.array(z.string()).optional(),
  /**
   * Which named workload profiles the gate runs. Absent runs the workload as
   * declared, once.
   */
  gateProfiles: z.array(z.string()).optional(),
});
export type CliConfig = z.infer<typeof CliConfig>;

export const CONFIG_FILE = "kzkt.config.yaml";

export const DEFAULT_CONFIG: Required<Pick<CliConfig, "failOn">> & CliConfig = {
  failOn: "error",
};
