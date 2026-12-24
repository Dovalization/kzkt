import { beforeEach, describe, expect, it, vi } from "vitest";

import { toPushFailure, toQueueFailure } from "@/components/canvas/push-failure";
import { RepositorySilentError } from "@/workspace/storage/silence-limit";

const FACTS = { gitProviderName: "GitHub", branch: "main" };

const httpError = (statusCode: number, response: string, isFromGitProvider = false): Error =>
  Object.assign(new Error(`HTTP Error: ${statusCode.toString()}`), {
    code: "HttpError",
    data: { statusCode, response, isFromGitProvider },
  });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("toPushFailure", () => {
  it("reads a refusal as rejected, with the choice of a version", () => {
    const refusal = Object.assign(new Error("Push rejected."), { code: "PushRejectedError" });

    expect(toPushFailure(refusal, FACTS)).toMatchObject({
      lastPush: "rejected",
      failure: { step: "push", error: { code: "versions-differ" } },
    });
  });

  it("reads the git proxy's not-connected answer as not connected, with nothing more to say", () => {
    expect(toPushFailure(httpError(404, "not-connected"), FACTS)).toEqual({
      lastPush: "not-connected",
      failure: undefined,
    });
  });

  it("says what the Git provider answered where the push did not arrive", () => {
    expect(toPushFailure(httpError(503, "Unavailable", true), FACTS)).toMatchObject({
      lastPush: "unreachable",
      failure: { step: "push", error: { status: 503, reason: "GitHub is not available." } },
    });
  });
});

describe("toQueueFailure", () => {
  it.each([
    ["a full disk", new DOMException("No space.", "QuotaExceededError"), "save", "storage-full"],
    ["an error that nobody knows", new Error("The disk is full."), "save", "unexpected-error"],
    ["a repository that is silent", new RepositorySilentError(), "sync", "repository-silent"],
    ["a Git provider that is down", httpError(502, "", true), "sync", "repository-unavailable"],
  ])("reads %s", (_case, thrown, step, code) => {
    expect(toQueueFailure(thrown, FACTS)).toMatchObject({ step, error: { code } });
  });
});
