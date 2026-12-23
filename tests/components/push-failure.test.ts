import { describe, expect, it } from "vitest";

import { toPushFailure } from "@/components/canvas/push-failure";

const gitError = (message: string, fields: object): Error =>
  Object.assign(new Error(message), fields);

describe("toPushFailure", () => {
  it("reads a refusal as rejected, and says what to press", () => {
    const refusal = gitError('Push rejected. Use "force: true" to override.', {
      code: "PushRejectedError",
    });

    expect(toPushFailure(refusal, "main")).toEqual({
      lastPush: "rejected",
      failure: "Somebody pushed a newer version. Press Sync to compare the two.",
    });
  });

  it("reads the git proxy's not-connected answer as not connected, with no raw error", () => {
    const notConnected = gitError("HTTP Error: 404 Not Found", {
      code: "HttpError",
      data: { statusCode: 404, statusMessage: "Not Found", response: "not-connected" },
    });

    expect(toPushFailure(notConnected, "main")).toEqual({
      lastPush: "not-connected",
      failure: undefined,
    });
  });

  it("reads any other HTTP error as unreachable, with its message", () => {
    const serverError = gitError("HTTP Error: 502 Bad Gateway", {
      code: "HttpError",
      data: { statusCode: 502, statusMessage: "Bad Gateway", response: "" },
    });

    expect(toPushFailure(serverError, "main")).toEqual({
      lastPush: "unreachable",
      failure: "HTTP Error: 502 Bad Gateway",
    });
  });

  it("names the branch when the thrown value is not an Error", () => {
    expect(toPushFailure("offline", "feature/cache")).toEqual({
      lastPush: "unreachable",
      failure: "feature/cache could not be pushed to the remote.",
    });
  });
});
