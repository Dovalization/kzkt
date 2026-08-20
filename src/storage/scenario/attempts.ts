import "server-only";

import { Attempt } from "kzkt/scenario/attempt";

import { getPrisma } from "@/shared/infra/prisma";

import type { Prisma } from "@prisma/client";

/**
 * Attempt persistence — Postgres, not local (`docs/MILESTONE-9.md`, Phase 9).
 *
 * The IndexedDB version this replaced was local "on the same reasoning" as
 * `storage/design/autosave.ts`: a scenario was reachable signed out, so
 * finishing one had to be too — invariant 12. That invariant is reversed;
 * this file's own shape is not. It still takes `userId` and `scenarioId`
 * without knowing what a scenario means — `scenario/attempt.ts` owns that —
 * and it still keeps append-only history apart from the mutable in-progress
 * design beside it (`storage/design/designs.ts`'s `getScenarioDesign`/
 * `saveScenarioDesign`), for the same reason the two were split before: a
 * frequently-overwritten draft and a never-overwritten history are different
 * access patterns, and one table serving both would make every debounced
 * save a rewrite of the whole attempt list.
 *
 * No "is this even an array" validation on the way out, unlike the IndexedDB
 * version — `findMany` already guarantees an array. What storage still
 * cannot guarantee is that each row's JSON still matches `Attempt`, which is
 * what's actually parsed below.
 */

/**
 * A user's attempts at one scenario, oldest first.
 *
 * Per record rather than all-or-nothing, deliberately: this is a list of past
 * attempts, and refusing all of them because one no longer parses would throw
 * away the rest that still do.
 */
export async function loadAttempts(userId: string, scenarioId: string): Promise<Attempt[]> {
  const rows = await getPrisma().attempt.findMany({
    where: { userId, scenarioId },
    orderBy: { createdAt: "asc" },
    select: { attempt: true },
  });

  const parsed = rows.map((row) => Attempt.safeParse(row.attempt));
  const dropped = parsed.filter((attempt) => !attempt.success).length;
  if (dropped > 0) {
    console.warn(
      `Dropped ${dropped.toString()} unreadable attempt(s) for scenario ${scenarioId} — they no longer match the schema.`,
    );
  }

  return parsed.flatMap((attempt) => (attempt.success ? [attempt.data] : []));
}

/**
 * Append an attempt and hand back the full list it joined.
 *
 * A plain insert rather than the read-modify-write the IndexedDB version
 * needed: Postgres, unlike one `idb-keyval` record, does not require reading
 * the whole history just to add a row to it. Unbounded, same reasoning as
 * before — an attempt is a design, submitting is deliberate, and "keep the
 * last N" would throw away the first attempt, usually the most interesting
 * one to compare against.
 */
export async function recordAttempt(
  userId: string,
  scenarioId: string,
  attempt: Attempt,
): Promise<Attempt[]> {
  await getPrisma().attempt.create({
    data: {
      userId,
      scenarioId,
      // Same round trip `storage/design/designs.ts`'s `toJsonValue` does: a
      // Zod-parsed object is already plain data, and this is what proves it
      // to Prisma's `InputJsonValue`, which does not accept an arbitrary
      // typed object directly.
      attempt: JSON.parse(JSON.stringify(attempt)) as Prisma.InputJsonValue,
    },
  });

  return loadAttempts(userId, scenarioId);
}
