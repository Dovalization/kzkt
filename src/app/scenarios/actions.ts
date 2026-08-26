"use server";

import { Design } from "kzkt/design/design";
import { WorkloadInput } from "kzkt/simulation/workload";
import { z } from "zod";

import { currentUser } from "@/shared/infra/auth";
import { fail, type Result, succeed, unauthorized } from "@/shared/utils/result";
import * as designs from "@/storage/design/designs";

/**
 * Scenario continuity, as Server Actions.
 *
 * Attempts were here too and are not any more: an attempt lives for the visit
 * (Phase 26), so there is nothing to write and nothing to scope by a session.
 * What is left is the in-progress DESIGN, which is a design like any other and
 * persists the way one does — the split from `@/app/designs/actions.ts` is the
 * storage split it mirrors, not a duplicate of it.
 */

const ScenarioId = z.string().min(1);

/** Same shape as `designs/actions.ts`'s own — not extracted at two call sites (Rule of Three). */
async function requireUserId(): Promise<string | null> {
  const user = await currentUser();
  return user?.id ?? null;
}

export interface ScenarioProgress {
  design: Design;
  workload: WorkloadInput | null;
}

/**
 * The design a signed-in visitor left this scenario at, or null if they never
 * saved one. Not called at all for a signed-out visitor — `design-provider.tsx`
 * seeds the scenario's own starter in that case, per the stateless-preview
 * decision in `docs/MILESTONE-9.md`.
 */
export async function getScenarioProgress(
  scenarioId: unknown,
): Promise<Result<ScenarioProgress | null>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedId = ScenarioId.safeParse(scenarioId);
  if (!parsedId.success) return fail("That does not look like a scenario id.", 400);

  const record = await designs.getScenarioDesign(userId, parsedId.data);
  return succeed(record ? { design: record.design, workload: record.workload } : null);
}

/**
 * Debounced from the client on every change to the design or workload — the
 * cloud-backed sibling of what `storage/design/autosave.ts`'s `startAutosave`
 * did for the local draft. `design`/`workload` are `unknown` for the reason
 * every Server Action input is: a client is not a trust boundary.
 */
export async function saveScenarioProgress(
  scenarioId: unknown,
  design: unknown,
  workload: unknown,
): Promise<Result<null>> {
  const userId = await requireUserId();
  if (!userId) return unauthorized();

  const parsedId = ScenarioId.safeParse(scenarioId);
  if (!parsedId.success) return fail("That does not look like a scenario id.", 400);

  const parsedDesign = Design.safeParse(design);
  if (!parsedDesign.success) return fail("That does not look like a design.", 400);

  const parsedWorkload = WorkloadInput.safeParse(workload);
  if (!parsedWorkload.success) return fail("That does not look like a workload.", 400);

  await designs.saveScenarioDesign({
    userId,
    scenarioId: parsedId.data,
    design: parsedDesign.data,
    workload: parsedWorkload.data,
  });

  return succeed(null);
}
