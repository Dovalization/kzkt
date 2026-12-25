import { describe, expect, it, vi } from "vitest";

import { AppFailure } from "@/shared/errors/app-failure";
import { readCaughtError } from "@/shared/errors/to-app-error";
import { announceIfSignedOut, subscribeToUnauthorized } from "@/workspace/storage/unauthorized";

describe("the answer of a Server Action", () => {
  it("asks the session watch where the person is signed out, and not for another refusal", () => {
    const ask = vi.fn();
    const unsubscribe = subscribeToUnauthorized(ask);

    announceIfSignedOut(readCaughtError(new AppFailure("storage-failed")));
    expect(ask).not.toHaveBeenCalled();

    announceIfSignedOut(readCaughtError(new AppFailure("signed-out")));
    expect(ask).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
