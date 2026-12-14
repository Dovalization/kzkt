import { Design } from "kzkt/design/design";
import { WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

import type { SolveInput } from "kzkt/simulation/output";

/**
 * A user's answer to a scenario, frozen at the moment they submitted it.
 *
 * `submittedAtMs` is epoch milliseconds rather than an ISO string: it sorts as a
 * number and carries no timezone to be misread. It arrives as data because
 * invariant 1 forbids reading a clock here — the caller stamps it, the
 * same way `idFactory` is a parameter rather than a `crypto.randomUUID()` call.
 */
export const Submission = z.object({
  design: Design,
  workload: WorkloadInput,
  trafficFactor: z.number().nonnegative(),
  registryVersion: z.string(),
  submittedAtMs: z.number().int().nonnegative(),
});
export type Submission = z.infer<typeof Submission>;

/**
 * The solve input an attempt was submitted with.
 *
 * The round trip the storage exists to make possible: hand this to `solve()`
 * and the numbers are the ones the user saw. `SolveInput` is a plain
 * interface rather than a schema — nothing parses solver output — so the stored
 * shape mirrors it here instead of extending it.
 */
export const toSolveInput = (attempt: Submission): SolveInput => ({
  design: attempt.design,
  workload: attempt.workload,
  registryVersion: attempt.registryVersion,
  trafficFactor: attempt.trafficFactor,
});
