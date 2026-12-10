import "client-only";

import { parseUnsavedSnapshot, writeTabRecord } from "@/design/storage/unsaved";

import type { Attempt } from "@/scenario/storage/attempt";
import type { Result } from "@/shared/utils/result";

/**
 * Where a visitor left a scenario, kept in the tab's `sessionStorage` until the tab closes
 * (ADR-046). The record is the one a visitor's design uses, under a key of its own.
 */

const KEY_PREFIX = "kzkt.attempt.";

const toKey = (scenarioId: string): string => `${KEY_PREFIX}${scenarioId}`;

/**
 * What this tab left the scenario at. A record this version cannot read gives nothing, so the
 * scenario's own starter opens, as it does for an account.
 */
export const readUnsavedAttempt = (storage: Storage, scenarioId: string): Attempt | undefined => {
  const read = parseUnsavedSnapshot(storage.getItem(toKey(scenarioId)));
  return read.kind === "found" ? read.unsaved : undefined;
};

export const writeUnsavedAttempt = (
  storage: Storage,
  scenarioId: string,
  attempt: Attempt,
): Result<void> => writeTabRecord(storage, toKey(scenarioId), attempt);
