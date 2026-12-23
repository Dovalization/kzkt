import { afterEach, describe, expect, it, vi } from "vitest";

/** What the git proxy answers with, over a Git provider that says what the test gives it. */

const session = vi.hoisted(() => ({ value: null as { user: { id: string } } | null }));

vi.mock("@/shared/infra/auth", () => ({ auth: () => Promise.resolve(session.value) }));
vi.mock("@/git-provider/storage/connections", () => ({
  findConnectionByHost: (host: string) =>
    Promise.resolve(
      host === "github.com"
        ? { credential: { kind: "active", accessToken: "the-token-of-the-session" } }
        : undefined,
    ),
}));

import { GET, POST } from "@/app/api/git/[...path]/route";

const REFS = ["github.com", "acme", "designs.git", "info", "refs"];

const send = (path: string[], method: "GET" | "POST" = "GET") => {
  const url = `https://kzkt.example/api/git/${path.join("/")}?service=git-upload-pack`;
  const request = new Request(url, {
    method,
    ...(method === "POST" && { body: "0000", headers: { "content-length": "4" } }),
  });
  const context = { params: Promise.resolve({ path }) };
  return method === "POST" ? POST(request, context) : GET(request, context);
};

const answerWith = (body: string, status: number, headers: Record<string, string>) => {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(body, { status, headers })));
};

afterEach(() => {
  vi.unstubAllGlobals();
  session.value = null;
});

describe("the type of the git proxy's answer", () => {
  it.each([
    ["GET", REFS, "application/x-git-upload-pack-advertisement"],
    ["GET", REFS, "application/x-git-receive-pack-advertisement"],
    [
      "POST",
      ["github.com", "acme", "designs", "git-upload-pack"],
      "application/x-git-upload-pack-result",
    ],
    [
      "POST",
      ["github.com", "acme", "designs", "git-receive-pack"],
      "application/x-git-receive-pack-result",
    ],
  ] as const)("keeps git's own: %s %s, %s", async (method, path, type) => {
    session.value = { user: { id: "ada" } };
    answerWith("0000", 200, { "content-type": type });

    const answer = await send([...path], method);

    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe(type);
  });

  it.each([
    "text/html; charset=utf-8",
    "TEXT/HTML",
    "image/svg+xml",
    "application/xhtml+xml",
    "application/x-git-upload-pack-result, text/html",
    "",
  ])("is plain text where the provider says %j, with its body and its status", async (type) => {
    session.value = { user: { id: "ada" } };
    answerWith("<h1>We are down</h1>", 503, type === "" ? {} : { "content-type": type });

    const answer = await send(REFS);

    expect(answer.status).toBe(503);
    expect(answer.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await answer.text()).toBe("<h1>We are down</h1>");
  });

  it("is plain text for the proxy's own refusals too", async () => {
    const notSignedIn = await send(REFS);
    session.value = { user: { id: "ada" } };
    const notConnected = await send(["git.example", "acme", "designs", "info", "refs"]);

    for (const answer of [notSignedIn, notConnected]) {
      expect(answer.status).toBe(404);
      expect(answer.headers.get("content-type")).toMatch(/^text\/plain/);
      expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    }
    expect(await notConnected.text()).toBe("not-connected");
  });

  it("holds nothing of the credential that the request carried", async () => {
    session.value = { user: { id: "ada" } };
    answerWith("Repository not found.", 404, {
      "content-type": "text/plain",
      "www-authenticate": 'Basic realm="the-token-of-the-session"',
      "set-cookie": "the-token-of-the-session",
    });

    const answer = await send(REFS);

    expect([...answer.headers].flat().join(" ")).not.toContain("the-token-of-the-session");
    expect(answer.headers.has("www-authenticate")).toBe(false);
    expect(answer.headers.has("set-cookie")).toBe(false);
  });
});

describe("who answered", () => {
  it("is marked on an answer of the Git provider, whatever its status", async () => {
    session.value = { user: { id: "ada" } };
    answerWith("Repository not found.", 404, {});

    const answer = await send(REFS);

    expect(answer.status).toBe(404);
    expect(answer.headers.get("x-answered-by")).toBe("git-provider");
  });

  it("is not marked where the proxy refuses, and a Git provider with no answer is a refusal", async () => {
    session.value = { user: { id: "ada" } };
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const answer = await send(REFS);

    expect(answer.status).toBe(502);
    expect(await answer.text()).toBe("no-answer");
    expect(answer.headers.get("x-answered-by")).toBeNull();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
