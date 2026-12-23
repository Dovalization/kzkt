import "fake-indexeddb/auto";

import http from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { readCaughtError } from "@/shared/errors/to-app-error";
import { toRepositoryId } from "@/workspace/repository";
import { commit } from "@/workspace/storage/history";
import { cloneRepository, pushBranch, writeOrigin } from "@/workspace/storage/remote";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { AppError } from "@/shared/errors/app-error";
import type { AddressInfo } from "node:net";

/**
 * What a failed request to a repository becomes, by the real git client against a real server that
 * answers with each status. Nothing here stands in for an error, because its shape is the subject.
 */

interface Answer {
  status: number;
  body: string;
  /** Our own server answers without the mark of the Git provider. */
  isOurs?: boolean;
  type?: string;
}

const PROXY_PREFIX = "/api/git/";
const AUTHOR = { name: "Ada", email: "ada@example.com" };
const ORIGIN = { gitProvider: "github", host: "github.com", projectPath: "acme/plans" };
const REPOSITORY_ID = toRepositoryId(ORIGIN);

const next: { refs: Answer; pack: Answer } = {
  refs: { status: 200, body: "" },
  pack: { status: 200, body: "" },
};

const toPacketLine = (line: string): string =>
  `${(line.length + 4).toString(16).padStart(4, "0")}${line}`;

/** The refs of an empty repository that takes a push. */
const EMPTY_REFS: Answer = {
  status: 200,
  type: "application/x-git-receive-pack-advertisement",
  body: [
    toPacketLine("# service=git-receive-pack\n"),
    "0000",
    toPacketLine(`${"0".repeat(40)} capabilities^{}\0report-status\n`),
    "0000",
  ].join(""),
};

const server = http.createServer((request, response) => {
  request.resume();
  request.on("end", () => {
    const {
      status,
      body,
      isOurs = false,
      type = "text/plain",
    } = request.method === "POST" ? next.pack : next.refs;
    response.writeHead(status, {
      "content-type": type,
      ...(!isOurs && { "x-answered-by": "git-provider" }),
    });
    response.end(body);
  });
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) =>
    input.startsWith(PROXY_PREFIX)
      ? await realFetch(`http://127.0.0.1:${port}/${input.slice(PROXY_PREFIX.length)}`, init)
      : new Response("{}"),
  );
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  server.close();
});

const failureOf = async (work: Promise<unknown>): Promise<AppError> =>
  await work.then(
    () => {
      throw new Error("the request should fail");
    },
    (error: unknown) => readCaughtError(error, { gitProviderName: "GitHub" }),
  );

const failedClone = async (answer: Answer): Promise<AppError> => {
  next.refs = answer;
  return await failureOf(cloneRepository(crypto.randomUUID(), REPOSITORY_ID, ORIGIN, "main"));
};

const failedPush = async (answer: Answer): Promise<AppError> => {
  next.refs = EMPTY_REFS;
  next.pack = answer;
  const workspaceId = crypto.randomUUID();
  await initRepository(workspaceId, REPOSITORY_ID);
  await writeOrigin(workspaceId, REPOSITORY_ID, ORIGIN);
  await writeFile(workspaceId, REPOSITORY_ID, "designs/a.yaml", "a: 1");
  await commit(workspaceId, REPOSITORY_ID, "One", AUTHOR);
  return await failureOf(pushBranch(workspaceId, REPOSITORY_ID, "main"));
};

const REQUESTS = { "a clone": failedClone, "a push": failedPush };

describe.each(Object.entries(REQUESTS))("%s that fails", (_name, request) => {
  it.each([
    [401, "Invalid username or token.", "connection-refused"],
    [403, "Write access to repository not granted.", "no-access"],
    [404, "Repository not found.", "repository-not-found"],
    [429, "Slow down.", "too-many-requests"],
    [418, "I'm a teapot.", "unexpected-error"],
    [500, "It broke.", "repository-unavailable"],
    [503, "No server is currently available.", "repository-unavailable"],
  ])("has the status and the words of GitHub: %i", async (status, body, code) => {
    const error = await request({ status, body });

    expect(error).toMatchObject({ code, status, response: body });
  });

  it.each([
    [404, "not-signed-in", "signed-out"],
    [404, "not-connected", "not-connected"],
    [413, "too-large", "too-large"],
    [429, "too-many-requests", "too-many-requests"],
    [502, "no-answer", "repository-unreachable"],
  ])("shows no status where our proxy refuses: %i %s", async (status, body, code) => {
    const error = await request({ status, body, isOurs: true });

    expect(error.code).toBe(code);
    expect(error).not.toHaveProperty("status");
    expect(error).not.toHaveProperty("response");
  });

  it("does not blame GitHub where our own server fails", async () => {
    const error = await request({ status: 504, body: "An error occurred", isOurs: true });

    expect(error).toMatchObject({ code: "server-error", status: 504 });
    expect(error.reason).not.toContain("GitHub");
  });

  it("reads the words of a page of an outage", async () => {
    const page = "<html><head><title>Down</title></head><body><h1>We are down</h1></body></html>";

    expect((await request({ status: 502, body: page })).response).toBe("We are down");
  });
});

describe("no server at all", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
  });

  it("is the connection of the person, with no status", async () => {
    const work = cloneRepository(crypto.randomUUID(), REPOSITORY_ID, ORIGIN, "main");

    expect((await failureOf(work)).code).toBe("no-network");
  });
});
