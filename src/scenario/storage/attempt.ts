import "client-only";

import FS from "@isomorphic-git/lightning-fs";
import { toDesignPath } from "kzkt/design/format/discover";
import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Where somebody left a scenario, kept across a reload and nowhere else.
 *
 * **An attempt is scratch state, and this storage is what says so.** It was a
 * `Design` row keyed `(userId, scenarioId)` — Phase 26 put it there so
 * reopening a problem gave you back what you were drawing, and that is still
 * right. What went with the row is the pretence that an attempt is a document:
 * it has no commits, no branches, no remote, and no place in the workspace
 * list. The row it replaced was already described as "scratch state for a
 * scenario" by the query that excluded it from the designs list; this is the
 * storage agreeing with that sentence instead of contradicting it.
 * Phase 35
 *
 * **Invariant 12 permits it, on the invariant's own test** — *would this
 * storage let someone use the tool across a reload WITHOUT EVER HAVING AN
 * ACCOUNT?* `/scenarios/[id]` is behind `proxy.ts` like everything the app
 * does; the exemption it used to have went in Phase 26. So the answer is no,
 * which is the same answer the workspace got.
 *
 * **Keyed by account, not just by browser.** The decision only required that an
 * attempt not follow you to another machine, and this is narrower than that on
 * purpose: `workspaceFilesystem` is per account already, and two people sharing
 * one browser profile finding each other's practice work would be the one
 * browser store in this app that leaks across accounts.
 */

/** A design and the traffic it was being run under, as an attempt holds them. */
export interface Attempt {
  design: Design;
  workload: WorkloadInput | undefined;
}

/**
 * One IndexedDB store per account, and the same one every time.
 *
 * `LightningFS` keys its store on the name, so two instances over one name are
 * two caches of one disk — mutually visible eventually and not predictably.
 * `workspaceFilesystem` memoises for exactly this reason and this is the same
 * hazard, not a copy of an optimisation.
 *
 * A store of its own rather than a directory inside the workspace's: a scenario
 * is not a repository, and the only thing keeping it out of the workspace list
 * would be `isRepository`'s `.git` check — which is a coincidence to depend on
 * rather than a boundary.
 */
const filesystems = new Map<string, FS>();

const attemptFilesystem = (accountId: string): FS => {
  const existing = filesystems.get(accountId);
  if (existing !== undefined) return existing;

  const filesystem = new FS(`kzkt-attempts-${accountId}`);
  filesystems.set(accountId, filesystem);
  return filesystem;
};

/**
 * The design file format, for a file no repository holds.
 *
 * Reused rather than a JSON blob of its own, because the format is what a
 * design IS on disk anywhere — and an attempt somebody wants to keep should be
 * copyable into a repository without a conversion step.
 */
const attemptPath = (scenarioId: string): string => `/${toDesignPath(scenarioId)}`;

/** What this account left this scenario at, or nothing if they never saved one. */
export const readAttempt = async (
  accountId: string,
  scenarioId: string,
): Promise<Attempt | undefined> => {
  const text = await attemptFilesystem(accountId)
    .promises.readFile(attemptPath(scenarioId), "utf8")
    .catch(() => undefined);
  if (typeof text !== "string") return undefined;

  try {
    const { document } = parseDesignText(text);
    return { design: fromDesignDocument(document), workload: toWorkload(document) };
  } catch {
    // A file this version cannot read is not a file to act on. Returning
    // nothing reseeds the scenario's own starter, which is what somebody
    // opening a problem expects when there is no work to resume.
    return undefined;
  }
};

/** Record where this account has got to. Overwrites; there is no history here. */
export const writeAttempt = async (
  accountId: string,
  scenarioId: string,
  attempt: Attempt,
): Promise<void> => {
  const text = toDesignText(toDesignDocument(attempt.design, attempt.workload));
  const fs = attemptFilesystem(accountId).promises;
  await fs.writeFile(attemptPath(scenarioId), text, "utf8");
  // The index goes to disk 500 ms after a write unless asked; `flushWorkspace` says why.
  await fs.flush();
};

/** Forget it, for somebody starting the problem again from its own starter. */
export const clearAttempt = async (accountId: string, scenarioId: string): Promise<void> => {
  const fs = attemptFilesystem(accountId).promises;
  await fs.unlink(attemptPath(scenarioId)).catch(() => undefined);
  await fs.flush();
};
