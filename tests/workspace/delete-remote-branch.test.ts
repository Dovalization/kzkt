import "fake-indexeddb/auto";

import http from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { toRepositoryId } from "@/workspace/repository";
import { commit, readHeadOid } from "@/workspace/storage/history";
import { createBranch } from "@/workspace/storage/refs";
import { deleteRemoteBranch, writeOrigin } from "@/workspace/storage/remote";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { AddressInfo } from "node:net";

const PROXY_PREFIX = "/api/git/";
const ORIGIN = { gitProvider: "github", host: "github.com", projectPath: "acme/plans" };
const REPOSITORY_ID = toRepositoryId(ORIGIN);
const NO_COMMIT = "0".repeat(40);

const toPacketLine = (line: string): string =>
  `${(line.length + 4).toString(16).padStart(4, "0")}${line}`;

const remote = { head: "", received: "" };

const server = http.createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    const isPush = request.method === "POST";
    if (isPush) remote.received += Buffer.concat(chunks).toString("latin1");
    // The report is itself packet lines, inside band 1 of the side band.
    const report = [toPacketLine("unpack ok\n"), toPacketLine("ok refs/heads/sale\n"), "0000"].join(
      "",
    );
    const lines = isPush
      ? [toPacketLine(`\u0001${report}`), "0000"]
      : [
          toPacketLine("# service=git-receive-pack\n"),
          "0000",
          toPacketLine(`${remote.head} refs/heads/main\0report-status delete-refs\n`),
          toPacketLine(`${remote.head} refs/heads/sale\n`),
          "0000",
        ];
    const type = isPush ? "result" : "advertisement";
    response.writeHead(200, {
      "content-type": `application/x-git-receive-pack-${type}`,
      "x-answered-by": "git-provider",
    });
    response.end(lines.join(""));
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
});

afterAll(() => {
  vi.unstubAllGlobals();
  server.close();
});

describe("a branch that is deleted on the remote", () => {
  it("is pushed as no commit, and no other ref goes with it", async () => {
    const workspaceId = crypto.randomUUID();
    await initRepository(workspaceId, REPOSITORY_ID);
    await writeOrigin(workspaceId, REPOSITORY_ID, ORIGIN);
    await writeFile(workspaceId, REPOSITORY_ID, "a.design.yaml", "title: A\n");
    await commit(workspaceId, REPOSITORY_ID, "One", { name: "Ada", email: "ada@example.com" });
    await createBranch(workspaceId, REPOSITORY_ID, "sale");
    remote.head = (await readHeadOid(workspaceId, REPOSITORY_ID)) ?? "";

    await deleteRemoteBranch(workspaceId, REPOSITORY_ID, "sale");

    expect(remote.received).toContain(`${remote.head} ${NO_COMMIT} refs/heads/sale`);
    expect(remote.received).not.toContain("refs/heads/main");
  });
});
