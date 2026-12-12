import { Design } from "kzkt/design/design";
import { WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

import type { SolveInput } from "kzkt/simulation/output";

/**
 * A user's answer to a scenario, frozen at the moment they submitted it.
 *
 * Here beside `objective.ts` and `findings-gate.ts` rather than with the code that
 * stores it: those three are what a scenario MEANS — what it grades, what it
 * withholds, and what finishing one produces — and none of them cares where the
 * bytes end up. `src/scenario/storage/attempt.ts` is the half that knows where
 * they go, and it writes a design without knowing what grades it.
 *
 * That sentence named lib/attempts.ts and IndexedDB until 2026-08-25, which
 * had been wrong since Phase 9 removed browser storage and Phase 26 made an
 * attempt an ordinary `Design` row — the split it describes survived both
 * moves, so only the address was stale.
 *
 * An attempt is a design, never a result.
 *
 * Phase 3.5 settled this for history — you store designs, never numbers — and
 * `solve()` being pure is what makes it safe: a stored design with its pinned
 * inputs re-solves to the figures it had at submission. Storing the output
 * instead would create the first place in this app where a saved number and a
 * computed one could disagree, and the saved one would be the one nobody
 * recomputes to check.
 *
 * `registryVersion` rides along for the one case purity does not cover. The
 * design re-solves against whatever the registry says TODAY, so a component
 * whose capacity moved changes what a past attempt means — silently, because
 * nothing stored is wrong. Keeping the hash makes that detectable rather than
 * invisible; nothing reads it yet, and it costs a string.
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
