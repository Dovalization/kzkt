import "fake-indexeddb/auto";

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { toRepositoryId } from "@/workspace/repository";
import { getWorkspaceFilesystem } from "@/workspace/storage/filesystem";
import { commit, readLog } from "@/workspace/storage/history";
import { createDesignInRepository } from "@/workspace/storage/new-design";
import {
  createBranch,
  listBranches,
  listRemoteTrackingBranches,
  readCurrentBranch,
  readRemoteTrackingOid,
} from "@/workspace/storage/refs";
import { cloneRepository, fetchRemote, pushBranch } from "@/workspace/storage/remote";
import { initRepository, readFile, writeFile } from "@/workspace/storage/working-tree";
import { ensureClone, publishTo, pullBranch } from "@/workspace/storage/workspace";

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

/** Set to send so many bytes of an answer whose address holds `address`, and then nothing. */
const stoppedAnswer: {
  address?: string | undefined;
  afterBytes?: number;
  onStopped?: () => void;
} = {};

const stopAfter = async (answer: Response, byteCount: number): Promise<Response> => {
  const whole = new Uint8Array(await answer.arrayBuffer());
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (byteCount > 0) controller.enqueue(whole.slice(0, byteCount));
    },
  });
  return new Response(body, { status: answer.status, headers: answer.headers });
};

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
    const { address, afterBytes = 0 } = stoppedAnswer;
    if (address !== undefined && input.includes(address)) {
      const stopped = await stopAfter(answer, afterBytes);
      stoppedAnswer.onStopped?.();
      return stopped;
    }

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
    branch: (name: string, from: string) => git("-C", directory, "branch", name, from),
    /** Somebody else's commit on `branch`, with the files it had. */
    move: (branch: string) => {
      const identity = ["-c", "user.name=Else", "-c", "user.email=else@example.com"];
      const commitTree = ["commit-tree", `${branch}^{tree}`, "-p", branch, "-m", "Their work"];
      const made = git("-C", directory, ...identity, ...commitTree);
      git("-C", directory, "update-ref", `refs/heads/${branch}`, made);
    },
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
      "There is a design called ledger already.",
    );
    expect(await readFile(workspaceId, id, "ledger.design.yaml")).toContain("Ledger");
    expect(await pullBranch(workspaceId, id)).toBe("current");
  });
});

/** Runs `work` against an answer that stops, and expects the failure of a silent repository. */
const expectSilence = async (
  stop: { address: string; afterBytes: number },
  work: () => Promise<unknown>,
) => {
  const stopped = new Promise<void>((resolve) => {
    Object.assign(stoppedAnswer, stop, { onStopped: resolve });
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  const failed = expect(work()).rejects.toThrow("The repository took too long to respond.");
  await stopped;
  // The reader has to take what arrived and ask for more before its wait can run out.
  await new Promise((resolve) => setImmediate(resolve));
  await vi.advanceTimersByTimeAsync(60_000);
  await failed;
  vi.useRealTimers();
  stoppedAnswer.address = undefined;
};

const withTwoBranches = async (name: string) => {
  const remote = emptyRemote(name, "main");
  await create(`ws-${name}-owner`, remote.origin, "main", "Checkout");
  remote.branch("sale", "main");
  return { remote, id: toRepositoryId(remote.origin) };
};

describe("a repository with more than one branch", () => {
  it("is cloned with each branch of the remote", async () => {
    const { remote, id } = await withTwoBranches("cloned-branches");

    await ensureClone("ws-cloned-branches", id, remote.origin, "main");

    expect(await listRemoteTrackingBranches("ws-cloned-branches", id)).toContain("sale");
  });

  it("keeps the local branch when the copy is opened at a branch that only the remote has", async () => {
    const { remote, id } = await withTwoBranches("opened-again");
    await ensureClone("ws-opened-again", id, remote.origin, "main");

    await ensureClone("ws-opened-again", id, remote.origin, "sale");

    expect(await listBranches("ws-opened-again", id)).toEqual(["main"]);
  });
});

describe("a branch that the remote does not have yet", () => {
  const setOrigin = async (workspaceId: string, id: string, projectPath: string) => {
    const { setConfig } = await import("isomorphic-git");
    const disk = { fs: getWorkspaceFilesystem(workspaceId), dir: `/${id}` };
    const value = `https://github.com/${projectPath}.git`;
    await setConfig({ ...disk, path: "remote.origin.url", value });
  };

  it.each([
    ["is at that commit still", false],
    ["has gone on", true],
  ])("is sent where it starts from a commit of a remote that %s", async (_name, hasMoved) => {
    const name = `starts-${String(hasMoved)}`;
    const { remote, id } = await withTwoBranches(name);
    await ensureClone(name, id, remote.origin, "main");
    if (hasMoved) for (const branch of ["main", "sale"]) remote.move(branch);
    await createBranch(name, id, "work");
    await writeFile(name, id, "work.design.yaml", "title: Work\n");
    await commit(name, id, "Work", AUTHOR);

    await pushBranch(name, id, "work");
    expect(remote.branches()).toContain("work");
    expect(remote.files("work")).toContain("work.design.yaml");
  });

  it.each(["main", "trunk"])(
    "is not sent to a remote that has none of its commits, on %s",
    async (theirBranch) => {
      const { remote, id } = await withTwoBranches(`one-${theirBranch}`);
      const other = emptyRemote(`other-${theirBranch}`, theirBranch);
      await create(`other-${theirBranch}`, other.origin, theirBranch, "Ledger");
      const workspaceId = `has-one-${theirBranch}`;
      await ensureClone(workspaceId, id, remote.origin, "main");
      await createBranch(workspaceId, id, "work");
      await setOrigin(workspaceId, id, other.origin.projectPath);

      const branch = theirBranch === "main" ? "work" : "main";
      await expect(pushBranch(workspaceId, id, branch)).rejects.toMatchObject({
        code: "unrelated-history",
        facts: { branch },
      });
      expect(other.branches()).toEqual([theirBranch]);
    },
  );

  it("is no way to publish into a repository that has commits on another branch", async () => {
    const remote = emptyRemote("published-into", "trunk");
    await create("ws-published-into", remote.origin, "trunk", "Ledger");
    await initRepository("ws-publisher", "local-1");
    await writeFile("ws-publisher", "local-1", "checkout.design.yaml", "title: Checkout\n");
    await commit("ws-publisher", "local-1", "Add checkout", AUTHOR);

    await expect(publishTo("ws-publisher", "local-1", remote.origin, "main")).rejects.toMatchObject(
      { code: "repository-in-use" },
    );
    expect(remote.branches()).toEqual(["trunk"]);
    expect(await listRemoteTrackingBranches("ws-publisher", "local-1")).toEqual([]);
    expect(await readFile("ws-publisher", "local-1", "checkout.design.yaml")).toContain("Checkout");
  });
});

/*
 * `isomorphic-git` takes an error in the middle of a body for the end of it, so each of these read
 * as an answer: an empty repository, fewer branches, a push refused with no words.
 */
describe("an answer that stops half way", () => {
  // Nothing at all, the first line, and part of the branches.
  it.each([0, 40, 200])("fails a clone whose list stops after %i bytes", async (afterBytes) => {
    const { remote, id } = await withTwoBranches(`clone-${String(afterBytes)}`);

    await expectSilence({ address: "/info/refs", afterBytes }, () =>
      cloneRepository("ws-clone", id, remote.origin, "main"),
    );
  });

  it("fails a fetch whose list stops, and takes no branch away", async () => {
    const { remote, id } = await withTwoBranches("fetched");
    await cloneRepository("ws-fetched", id, remote.origin, "main");

    await expectSilence({ address: "/info/refs", afterBytes: 200 }, () =>
      fetchRemote("ws-fetched", id),
    );

    expect(await readRemoteTrackingOid("ws-fetched", id, "main")).toBeDefined();
    expect(await readRemoteTrackingOid("ws-fetched", id, "sale")).toBeDefined();
  });

  it("fails a push whose answer stops at its start", async () => {
    const { remote } = await withTwoBranches("pushed");

    await expectSilence({ address: ".git/git-receive-pack", afterBytes: 0 }, () =>
      create("ws-pushed-again", remote.origin, "main", "Ledger"),
    );
  });
});

describe("a push after somebody else pushed", () => {
  // `isomorphic-git` asks this copy for their commit, does not find it, and said that an object was
  // missing: the board then said that it could not reach the repository.
  it("is a refused push", async () => {
    const remote = emptyRemote("moved", "main");
    const id = toRepositoryId(remote.origin);
    await create("ws-moved-owner", remote.origin, "main", "Checkout");
    await cloneRepository("ws-moved", id, remote.origin, "main");
    remote.move("main");
    await writeFile("ws-moved", id, "ledger.design.yaml", "title: Ledger\n");
    await commit("ws-moved", id, "Add design: Ledger", AUTHOR);

    await expect(pushBranch("ws-moved", id, "main")).rejects.toMatchObject({
      code: "PushRejectedError",
      message: "The repository has commits that this copy does not have.",
    });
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
