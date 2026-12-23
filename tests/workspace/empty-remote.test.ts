import "fake-indexeddb/auto";

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { toRepositoryId } from "@/workspace/repository";
import { commit, readLog } from "@/workspace/storage/history";
import { createDesignInRepository } from "@/workspace/storage/new-design";
import { readCurrentBranch, readRemoteTrackingOid } from "@/workspace/storage/refs";
import { cloneRepository } from "@/workspace/storage/remote";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import { publishTo, pullBranch } from "@/workspace/storage/workspace";

import type { AddressInfo } from "node:net";

/**
 * A repository that nobody has pushed to, on a real git server. The bug was in what the clone of
 * an empty repository leaves behind, so nothing here stands in for the clone or the push.
 */

const AUTHOR = { name: "Ada", email: "ada@example.com" };
const gitRoot = mkdtempSync(join(tmpdir(), "kzkt-empty-remote-"));
const PROXY_PREFIX = "/api/git/github.com/";

const git = (...args: string[]): string => execFileSync("git", args, { encoding: "utf8" }).trim();

/** `git http-backend` is git's own server, spoken to over CGI. */
const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://git");
  const backend = spawn("git", ["http-backend"], {
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: gitRoot,
      GIT_HTTP_EXPORT_ALL: "1",
      PATH_INFO: url.pathname,
      QUERY_STRING: url.search.slice(1),
      REQUEST_METHOD: request.method,
      CONTENT_TYPE: request.headers["content-type"] ?? "",
      REMOTE_USER: "test",
    },
  });
  request.pipe(backend.stdin);
  const chunks: Buffer[] = [];
  backend.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
  backend.on("close", () => {
    const answer = Buffer.concat(chunks);
    const headersEnd = answer.indexOf("\r\n\r\n");
    const headers = answer
      .subarray(0, headersEnd)
      .toString()
      .split("\r\n")
      .map((line) => line.split(": ") as [string, string]);
    const status = headers.find(([name]) => name.toLowerCase() === "status")?.[1];
    response.writeHead(
      status === undefined ? 200 : Number(status.split(" ")[0]),
      Object.fromEntries(headers.filter(([name]) => name.toLowerCase() !== "status")),
    );
    response.end(answer.subarray(headersEnd + 4));
  });
});

/** Set to lose the answer to the next push, after the server has taken it. */
const lostAnswer: { onTaken?: (() => void) | undefined } = {};

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (!input.startsWith(PROXY_PREFIX)) return new Response("{}");

    const answer = await realFetch(
      `http://127.0.0.1:${port}/${input.slice(PROXY_PREFIX.length)}`,
      init,
    );
    const isPush = input.endsWith("/git-receive-pack");
    if (!isPush || lostAnswer.onTaken === undefined) return answer;

    lostAnswer.onTaken();
    return await new Promise<Response>(() => {});
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
  server.close();
});

/** An empty repository on the server, whose first branch the host names `defaultBranch`. */
const emptyRemote = (name: string, defaultBranch: string) => {
  const directory = join(gitRoot, "acme", `${name}.git`);
  mkdirSync(directory, { recursive: true });
  git("init", "--quiet", "--bare", "-b", defaultBranch, directory);
  git("-C", directory, "config", "http.receivepack", "true");
  return {
    origin: { gitProvider: "github", host: "github.com", projectPath: `acme/${name}` },
    branches: () => git("-C", directory, "branch", "--format=%(refname:short)").split("\n"),
    files: (branch: string) =>
      git("-C", directory, "ls-tree", "-r", "--name-only", branch).split("\n"),
  };
};

const create = async (
  workspaceId: string,
  origin: { gitProvider: string; host: string; projectPath: string },
  branch: string,
  title: string,
) =>
  await createDesignInRepository({
    workspaceId,
    origin,
    branch,
    designPath: `${title.toLowerCase()}.design.yaml`,
    title,
    author: AUTHOR,
  });

describe("a new design in a repository with no commits", () => {
  it.each(["main", "trunk"])("is the first commit, on the branch `%s`", async (branch) => {
    const remote = emptyRemote(`first-on-${branch}`, branch);

    await create(`ws-${branch}`, remote.origin, branch, "Checkout");

    expect(remote.branches()).toEqual([branch]);
    expect(remote.files(branch)).toEqual(["checkout.design.yaml"]);
  });

  it("is followed by a second one, and the copy keeps up with the remote", async () => {
    const remote = emptyRemote("second", "main");
    const id = toRepositoryId(remote.origin);

    await create("ws-second", remote.origin, "main", "Checkout");
    await create("ws-second", remote.origin, "main", "Ledger");

    expect(remote.files("main")).toEqual(["checkout.design.yaml", "ledger.design.yaml"]);
    expect(await readRemoteTrackingOid("ws-second", id, "main")).toBe(
      (await readLog("ws-second", id, 1))[0]?.oid,
    );
    expect(await pullBranch("ws-second", id)).toBe("current");
  });

  /** What a browser holds where the first design was tried before this worked. */
  it("takes along a design that an earlier attempt left on the wrong branch", async () => {
    const remote = emptyRemote("left-behind", "main");
    const workspaceId = "ws-left-behind";
    const id = toRepositoryId(remote.origin);
    await cloneRepository(workspaceId, id, remote.origin, "main");
    await writeFile(workspaceId, id, "earlier.design.yaml", "title: Earlier\n");
    await commit(workspaceId, id, "Add design: Earlier", AUTHOR);
    expect(await readCurrentBranch(workspaceId, id)).toBe("master");

    await create(workspaceId, remote.origin, "main", "Checkout");

    expect(remote.branches()).toEqual(["main"]);
    expect(remote.files("main")).toEqual(["checkout.design.yaml", "earlier.design.yaml"]);
  });

  it("does not start a branch that a repository with commits does not have", async () => {
    const remote = emptyRemote("has-commits", "main");
    await create("ws-owner", remote.origin, "main", "Checkout");

    await expect(create("ws-other", remote.origin, "gone", "Ledger")).rejects.toThrow(/gone/);
    expect(remote.branches()).toEqual(["main"]);
  });
});

describe("a new design whose push is taken and never answered", () => {
  it("says that it failed, and finds its own design on the next try", async () => {
    const remote = emptyRemote("unanswered", "main");
    const workspaceId = "ws-unanswered";
    const id = toRepositoryId(remote.origin);
    await create(workspaceId, remote.origin, "main", "Checkout");
    const taken = new Promise<void>((resolve) => {
      lostAnswer.onTaken = resolve;
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const failed = expect(create(workspaceId, remote.origin, "main", "Ledger")).rejects.toThrow(
      "The repository took too long to respond.",
    );
    await taken;
    lostAnswer.onTaken = undefined;
    await vi.advanceTimersByTimeAsync(60_000);
    await failed;
    vi.useRealTimers();

    // The server has it, and this browser was told nothing, so its copy holds it no longer.
    expect(remote.files("main")).toContain("ledger.design.yaml");
    expect(await readFile(workspaceId, id, "ledger.design.yaml")).toBeUndefined();

    await expect(create(workspaceId, remote.origin, "main", "Ledger")).rejects.toThrow(
      "already has a design called ledger",
    );
    expect(await readFile(workspaceId, id, "ledger.design.yaml")).toContain("Ledger");
    expect(await pullBranch(workspaceId, id)).toBe("current");
  });
});

describe("publishing to a repository with no commits", () => {
  it("lands on the branch that the design has here", async () => {
    const remote = emptyRemote("published", "main");
    await initRepository("ws-publish", "local-1");
    await writeFile("ws-publish", "local-1", "checkout.design.yaml", "title: Checkout\n");
    await commit("ws-publish", "local-1", "Add design: Checkout", AUTHOR);

    await publishTo("ws-publish", "local-1", remote.origin, "main");

    expect(remote.files("main")).toEqual(["checkout.design.yaml"]);
  });
});
