import "client-only";

import FS from "@isomorphic-git/lightning-fs";
import { toDesignPath } from "kzkt/design/format/discover";
import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { toDesignText, tryParseDesignText } from "kzkt/design/format/text";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Where somebody left a scenario, kept across a reload and nowhere else.
 *
 * **An attempt is scratch state, and this storage is what says so.** It has no
 * commits, no branches, no remote, and no place in the workspace list. Phase 35
 *
 * **Every attempt is in the store this browser shares** (ADR-047), for a visitor
 * and for an account. Before ADR-047 an account kept its attempts in a store of
 * its own. The first time an account opens a scenario, its old attempt is copied
 * to the shared store, and the old copy stays where it was.
 */

/** A design and the traffic it was being run under, as an attempt holds them. */
export interface Attempt {
  design: Design;
  workload: WorkloadInput | undefined;
}

/** The attempts of everybody who uses this browser. */
const SHARED_ATTEMPTS = "kzkt-shared-attempts";

/** Where an account kept its attempts before ADR-047. */
const toAccountAttempts = (accountId: string): string => `kzkt-attempts-${accountId}`;

/**
 * One `LightningFS` per store, and the same one every time.
 *
 * `LightningFS` keys its store on the name, so two instances over one name are
 * two caches of one disk — mutually visible eventually and not predictably.
 * `getWorkspaceFilesystem` memoises for exactly this reason and this is the same
 * hazard, not a copy of an optimisation.
 *
 * A store of its own rather than a directory inside a workspace: a scenario is
 * not a repository, and the only thing keeping it out of the workspace list
 * would be `isRepository`'s `.git` check — which is a coincidence to depend on
 * rather than a boundary.
 */
const filesystems = new Map<string, FS>();

const attemptFilesystem = (storeName: string): FS => {
  const existing = filesystems.get(storeName);
  if (existing !== undefined) return existing;

  const filesystem = new FS(storeName);
  filesystems.set(storeName, filesystem);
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

/**
 * What reading an attempt found. An attempt that does not parse keeps its bytes and the reason,
 * so the scenario can say so and offer the file before anything writes over it.
 */
export type AttemptRead =
  | { kind: "none" }
  | { kind: "read"; attempt: Attempt }
  | { kind: "unreadable"; text: string; reason: string };

/** Where this browser left this scenario. */
export const readAttempt = async (scenarioId: string): Promise<AttemptRead> => {
  const text = await attemptFilesystem(SHARED_ATTEMPTS)
    .promises.readFile(attemptPath(scenarioId), "utf8")
    .catch(() => undefined);
  if (typeof text !== "string") return { kind: "none" };

  const parsed = tryParseDesignText(text);
  if (parsed.kind === "unreadable") return { kind: "unreadable", text, reason: parsed.reason };

  const { document } = parsed;
  const attempt = { design: fromDesignDocument(document), workload: toWorkload(document) };
  // An old-line file is saved in the current format at once, because nothing else saves an attempt
  // that is opened and not changed.
  if (parsed.migratedFromSchemaLine?.startsWith("sdc/") === true) {
    await writeAttempt(scenarioId, attempt);
  }
  return { kind: "read", attempt };
};

/** Record where this browser has got to. Overwrites; there is no history here. */
export const writeAttempt = async (scenarioId: string, attempt: Attempt): Promise<void> => {
  const text = toDesignText(toDesignDocument(attempt.design, attempt.workload));
  const fs = attemptFilesystem(SHARED_ATTEMPTS).promises;
  await fs.writeFile(attemptPath(scenarioId), text, "utf8");
  // The index goes to disk 500 ms after a write unless asked; `flushWorkspace` says why.
  await fs.flush();
};

/** Forget it, for somebody starting the problem again from its own starter. */
export const clearAttempt = async (scenarioId: string): Promise<void> => {
  const fs = attemptFilesystem(SHARED_ATTEMPTS).promises;
  await fs.unlink(attemptPath(scenarioId)).catch(() => undefined);
  await fs.flush();
};

const isPresent = (fs: FS["promises"], path: string): Promise<boolean> =>
  fs.stat(path).then(
    () => true,
    () => false,
  );

/**
 * Copy the attempt an account kept before ADR-047 to the shared store, once per scenario.
 *
 * The copy never writes over an attempt the shared store already has, and the old copy stays. A
 * mark in the account's own store says that the copy happened, so an attempt that somebody clears
 * later does not come back. An account with no old store gets no new one: `new FS` makes the
 * database it names.
 */
export const ensureAccountAttemptCopied = async (
  accountId: string,
  scenarioId: string,
): Promise<void> => {
  const storeName = toAccountAttempts(accountId);
  const databases = await indexedDB.databases();
  if (!databases.some(({ name }) => name === storeName)) return;

  const accountFs = attemptFilesystem(storeName).promises;
  const copiedMark = `/${scenarioId}.copied`;
  if (await isPresent(accountFs, copiedMark)) return;

  const path = attemptPath(scenarioId);
  const text = await accountFs.readFile(path, "utf8").catch(() => undefined);
  if (typeof text !== "string") return;

  const sharedFs = attemptFilesystem(SHARED_ATTEMPTS).promises;
  if (!(await isPresent(sharedFs, path))) {
    await sharedFs.writeFile(path, text, "utf8");
    await sharedFs.flush();
  }
  await accountFs.writeFile(copiedMark, "", "utf8");
  await accountFs.flush();
};
