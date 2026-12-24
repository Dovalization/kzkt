import { AppFailure } from "@/shared/errors/app-failure";
import { readCaughtError, toAppError } from "@/shared/errors/to-app-error";

import type { RepositoryProblem } from "./repository-snapshot";
import type { AppErrorCode, AppErrorFacts } from "@/shared/errors/catalogue";
import type { PushStatus } from "@/workspace/local-repository-state";

interface PushFailure {
  lastPush: Exclude<PushStatus, "pushed">;
  failure: RepositoryProblem | undefined;
}

/** The branch moved, and both sides have work. The conflict window has the two versions to choose from. */
export const buildVersionsDiffer = (): RepositoryProblem => ({
  step: "push",
  error: toAppError(new AppFailure("versions-differ")),
});

/** What a push that failed leaves the repository in, and what a person is told. */
export const toPushFailure = (thrown: unknown, facts: AppErrorFacts): PushFailure => {
  const error = readCaughtError(thrown, facts);
  // The panel has its own words for this one, and the way to connect.
  if (error.code === "not-connected") return { lastPush: "not-connected", failure: undefined };
  if (error.code === "newer-commits")
    return { lastPush: "rejected", failure: buildVersionsDiffer() };

  return { lastPush: "unreachable", failure: { step: "push", error } };
};

/** What the browser's own storage throws, and what nobody knows, came from a write of the design. */
const WRITE_CODES: ReadonlySet<AppErrorCode> = new Set([
  "storage-full",
  "storage-failed",
  "unexpected-error",
]);

/** Why work in the queue failed: a write of the design, or a question that the queue asks the repository. */
export const toQueueFailure = (thrown: unknown, facts: AppErrorFacts): RepositoryProblem => {
  const error = readCaughtError(thrown, facts);
  return { step: WRITE_CODES.has(error.code) ? "save" : "sync", error };
};
