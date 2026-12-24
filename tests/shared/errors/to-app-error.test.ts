import { FormatError } from "kzkt/design/format/errors";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppFailure } from "@/shared/errors/app-failure";
import { type AppErrorCode, CATALOGUE, writeErrorWords } from "@/shared/errors/catalogue";
import { buildErrorDetails, describeErrorDetail } from "@/shared/errors/error-details";
import { readCaughtError, toAppError } from "@/shared/errors/to-app-error";

/** One object for whatever was thrown. The shapes that a request gives are in `http-failures.test.ts`. */

const GITHUB = { gitProviderName: "GitHub" };

const pushError = (details: string) =>
  Object.assign(new Error(`One or more branches were not updated: ${details}`), {
    code: "GitPushError",
    data: { prettyDetails: details },
  });

const fileSystemError = (code: string) => Object.assign(new Error(`${code}: /designs`), { code });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("an error that this app did not throw", () => {
  it.each<[string, unknown, AppErrorCode, string | undefined]>([
    ["Chrome with no network", new TypeError("Failed to fetch"), "no-network", undefined],
    [
      "Firefox with no network",
      new TypeError("NetworkError when attempting to fetch resource."),
      "no-network",
      undefined,
    ],
    ["Safari with no network", new TypeError("Load failed"), "no-network", undefined],
    [
      "a design file that this build does not read",
      new FormatError("nodes.api", "has no component"),
      "file-unreadable",
      "nodes.api — has no component",
    ],
    [
      "a branch that moved during the push",
      pushError("\n  - refs/heads/main: failed to update ref"),
      "newer-commits",
      undefined,
    ],
    [
      "a rule of the branch",
      pushError("\n  - refs/heads/main: protected branch hook declined"),
      "change-refused",
      "refs/heads/main: protected branch hook declined",
    ],
    ["a full disk", fileSystemError("ENOSPC"), "storage-full", undefined],
    [
      "a full quota",
      new DOMException("The quota has been exceeded.", "QuotaExceededError"),
      "storage-full",
      undefined,
    ],
    [
      "a part of the app that Turbopack cannot load",
      new Error(
        "Failed to load chunk /_next/static/chunks/0dcb8fbb7c502475.js from module 85536: ChunkLoadError",
      ),
      "app-updated",
      undefined,
    ],
    [
      "a part of the app that webpack cannot load",
      Object.assign(new Error("Loading chunk 412 failed."), { name: "ChunkLoadError" }),
      "app-updated",
      undefined,
    ],
    [
      "a module that Chrome cannot import",
      new TypeError("Failed to fetch dynamically imported module: https://example.test/_next/a.js"),
      "app-updated",
      undefined,
    ],
    [
      "a module that Firefox cannot import",
      new TypeError("error loading dynamically imported module: https://example.test/_next/a.js"),
      "app-updated",
      undefined,
    ],
    [
      "a module that Safari cannot import",
      new TypeError("Importing a module script failed."),
      "app-updated",
      undefined,
    ],
    ["a file system error", fileSystemError("EIO"), "storage-failed", "EIO: /designs"],
    [
      "a closed database",
      new DOMException("The database connection is closing.", "InvalidStateError"),
      "storage-failed",
      "The database connection is closing.",
    ],
  ])("%s", (_name, thrown, code, response) => {
    const error = toAppError(thrown, GITHUB);

    expect(error.code).toBe(code);
    expect(error.response).toBe(response);
    expect(error).not.toHaveProperty("status");
  });

  it.each<[unknown, string | undefined]>([
    [
      new TypeError("Cannot read properties of undefined (reading 'fetch')"),
      "TypeError: Cannot read properties of undefined (reading 'fetch')",
    ],
    [new Error("Something else"), "Something else"],
    ["only words", "only words"],
    [new Error("at https://ada:pw@github.com/x"), "at [link]"],
    [undefined, undefined],
    [{ some: "object" }, undefined],
  ])("shows its own message where nobody knows it: %s", (thrown, response) => {
    const error = toAppError(thrown);

    expect(error.code).toBe("unexpected-error");
    expect(error.response).toBe(response);
  });

  it("goes to the console as it was thrown, and a refusal of our own does not", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const thrown = new Error("Something else");

    readCaughtError(thrown);
    readCaughtError(new AppFailure("name-taken", { designName: "checkout" }));

    expect(log.mock.calls).toEqual([[thrown]]);
  });
});

describe("the object", () => {
  it.each(Object.keys(CATALOGUE) as AppErrorCode[])(
    "%s has two sentences, a step, and nothing that a server cannot send",
    (code) => {
      const error = toAppError(new AppFailure(code), GITHUB);

      expect(error).toEqual({
        code,
        ...writeErrorWords(code, GITHUB),
        actions: CATALOGUE[code].actions,
      });
      expect(structuredClone(error)).toEqual(error);
      expect(`${error.reason} ${error.nextStep}`).not.toMatch(/undefined|KZKT/);
      expect([error.reason.at(-1), error.nextStep.at(-1)]).toEqual([".", "."]);
    },
  );

  it("keeps the facts of the failure and those of the screen", () => {
    const failure = new AppFailure("uncommitted-changes", { branch: "draft" });

    expect(toAppError(failure).reason).toBe("Your changes on draft are not committed.");
    expect(failure.message).toBe(
      "Your changes on draft are not committed. Commit them first, then try again.",
    );
  });
});

describe("the line under a message, and the copied text", () => {
  const down = {
    ...toAppError(new AppFailure("repository-unavailable"), GITHUB),
    status: 503,
    response: "No server is currently available to service your request.",
  };

  it("is the status with its text, else what was said, else nothing", () => {
    expect(describeErrorDetail(down)).toBe("503 Service Unavailable");
    expect(describeErrorDetail({ ...down, status: 599 })).toBe("599");
    expect(describeErrorDetail(toAppError(new Error("Something else")))).toBe("Something else");
    expect(describeErrorDetail(toAppError(new AppFailure("no-network")))).toBeUndefined();
  });

  it("copies the whole response, the code, the version and the browser", () => {
    const text = buildErrorDetails({
      title: "Could not create the design",
      error: down,
      version: "1a2b3c4",
      browser: "Firefox/140",
    });

    expect(text.split("\n")).toEqual([
      "Could not create the design",
      "GitHub is not available. Wait a moment, then try again.",
      "",
      "503 Service Unavailable",
      "No server is currently available to service your request.",
      "Code: repository-unavailable",
      "Version: 1a2b3c4",
      "Browser: Firefox/140",
    ]);
  });

  it("copies a message once, and no version where there is none", () => {
    const error = toAppError(new Error("Something else"));
    const text = buildErrorDetails({ title: "T", error, version: undefined, browser: "B" });

    expect(text.match(/Something else/g)).toHaveLength(1);
    expect(text).not.toContain("Version");
  });
});
