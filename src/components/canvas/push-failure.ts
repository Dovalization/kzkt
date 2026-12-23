import type { PushStatus } from "@/workspace/local-repository-state";

interface PushFailure {
  lastPush: Exclude<PushStatus, "pushed">;
  failure: string | undefined;
}

/**
 * What a failed push says to the user.
 *
 * **Git's own classification, rather than one invented here.** A refusal
 * and a failure to deliver are the two things a push can do wrong, and
 * they are different states to a user: one means the remote holds work
 * this copy does not, the other means nobody knows. `isomorphic-git`
 * names the first `PushRejectedError`, so there is nothing to guess.
 */
export const toPushFailure = (error: unknown, branchName: string): PushFailure => {
  const { code, data } = (typeof error === "object" && error !== null ? error : {}) as {
    code?: string;
    data?: { response?: string };
  };
  // The git proxy's own answer when this session holds no live connection to the host.
  const isNotConnected = code === "HttpError" && data?.response === "not-connected";
  if (isNotConnected) return { lastPush: "not-connected", failure: undefined };

  // Sync stands beside the popover, and it shows the two versions to choose from.
  if (code === "PushRejectedError") {
    return {
      lastPush: "rejected",
      failure: "Somebody pushed a newer version. Press Sync to compare the two.",
    };
  }

  return {
    lastPush: "unreachable",
    failure:
      error instanceof Error ? error.message : `${branchName} could not be pushed to the remote.`,
  };
};
