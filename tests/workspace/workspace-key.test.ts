import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/workspace/storage/workspace-key");

const { clearWorkspaceKeys, holdsWorkspaceKey, readWorkspaceKey } =
  await import("@/workspace/storage/workspace-key");

const KEY = Buffer.from(new Uint8Array(32).fill(9)).toString("base64url");

const fetchKey = vi.fn<typeof fetch>();

const answer = (body: unknown, status = 200) =>
  fetchKey.mockResolvedValueOnce(Response.json(body, { status }));

beforeEach(() => {
  clearWorkspaceKeys();
  fetchKey.mockReset();
  vi.stubGlobal("fetch", fetchKey);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the key this tab holds", () => {
  it("is asked for once, without a cache, and cannot be read back out", async () => {
    answer({ workspaceId: "1001", key: KEY });

    const key = await readWorkspaceKey("1001");
    expect(await readWorkspaceKey("1001")).toBe(key);
    expect(fetchKey).toHaveBeenCalledTimes(1);
    expect(fetchKey).toHaveBeenCalledWith("/api/workspace-key", { cache: "no-store" });
    expect(key.extractable).toBe(false);
  });

  it("is not held after a refusal, so a later sign-in can ask again", async () => {
    fetchKey.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(readWorkspaceKey("1001")).rejects.toThrow(/Sign in/);

    answer({ workspaceId: "1001", key: KEY });
    await expect(readWorkspaceKey("1001")).resolves.toBeDefined();
  });

  it("refuses a key for another account's workspace", async () => {
    answer({ workspaceId: "1002", key: KEY });

    await expect(readWorkspaceKey("1001")).rejects.toThrow(/not signed in/);
  });

  it("is forgotten, and asked for again", async () => {
    answer({ workspaceId: "1001", key: KEY });
    await readWorkspaceKey("1001");

    expect(holdsWorkspaceKey()).toBe(true);
    clearWorkspaceKeys();
    expect(holdsWorkspaceKey()).toBe(false);
    answer({ workspaceId: "1001", key: KEY });
    await readWorkspaceKey("1001");
    expect(fetchKey).toHaveBeenCalledTimes(2);
  });
});
