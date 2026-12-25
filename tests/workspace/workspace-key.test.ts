import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/workspace/storage/workspace-key");

const { clearWorkspaceKeys, holdsWorkspaceKey, readWorkspaceKey } =
  await import("@/workspace/storage/workspace-key");
const { subscribeToUnauthorized } = await import("@/workspace/storage/unauthorized");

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

  it("is the key that the server sent, byte for byte", async () => {
    answer({ workspaceId: "1001", key: KEY });
    const key = await readWorkspaceKey("1001");
    const sent = await crypto.subtle.importKey(
      "raw",
      new Uint8Array(32).fill(9),
      "AES-GCM",
      false,
      ["decrypt"],
    );
    const iv = new Uint8Array(12);

    const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new Uint8Array([1]));
    const opened = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, sent, sealed);

    expect(new Uint8Array(opened)).toEqual(new Uint8Array([1]));
  });

  it("tells the session watch of a 401, and of no other refusal", async () => {
    const ask = vi.fn();
    const unsubscribe = subscribeToUnauthorized(ask);

    fetchKey.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(readWorkspaceKey("1001")).rejects.toThrow();
    expect(ask).not.toHaveBeenCalled();

    fetchKey.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(readWorkspaceKey("1001")).rejects.toThrow();
    expect(ask).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("refuses a key for another account's workspace", async () => {
    answer({ workspaceId: "1002", key: KEY });

    await expect(readWorkspaceKey("1001")).rejects.toThrow(/signed out/);
  });

  it("is asked for no more by a page that closed it", async () => {
    // Closed for as long as the page is loaded, so this test has a module of its own.
    vi.resetModules();
    const page = await import("@/workspace/storage/workspace-key");
    answer({ workspaceId: "1001", key: KEY });
    await page.readWorkspaceKey("1001");

    page.forgetWorkspaceKeysForGood();

    expect(page.holdsWorkspaceKey()).toBe(false);
    await expect(page.readWorkspaceKey("1001")).rejects.toThrow(/signed out/);
    page.clearWorkspaceKeys();
    await expect(page.readWorkspaceKey("1001")).rejects.toThrow(/signed out/);
    expect(fetchKey).toHaveBeenCalledTimes(1);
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
