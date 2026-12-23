import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isExemptRoute } from "@/proxy-exemptions";

const auth = vi.hoisted(() => vi.fn<() => Promise<{ user: { id: string } } | null>>());
vi.mock("@/shared/infra/auth", () => ({ auth }));

const SECRET = "a-workspace-secret-of-at-least-thirty-two-chars";

/** `env.ts` parses at import, so each case stubs the environment and imports the route afresh. */
const loadRoute = async () => {
  vi.resetModules();
  vi.stubEnv("WORKSPACE_KEY_SECRET", SECRET);
  return await import("@/app/api/workspace-key/route");
};

const readKey = async (accountId: string) => {
  auth.mockResolvedValue({ user: { id: accountId } });
  const { GET } = await loadRoute();
  return (await (await GET()).json()) as { workspaceId: string; key: string };
};

beforeEach(() => {
  auth.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the key of an account's local designs", () => {
  it("answers 404 with no session", async () => {
    auth.mockResolvedValue(null);
    const { GET } = await loadRoute();

    expect((await GET()).status).toBe(404);
  });

  it("is 32 bytes, the same each time for one account, and not cached", async () => {
    auth.mockResolvedValue({ user: { id: "1001" } });
    const { GET } = await loadRoute();
    const response = await GET();
    const body = (await response.json()) as { workspaceId: string; key: string };

    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(body.workspaceId).toBe("1001");
    expect(Buffer.from(body.key, "base64url")).toHaveLength(32);
    expect((await readKey("1001")).key).toBe(body.key);
  });

  it("differs between accounts", async () => {
    expect((await readKey("1001")).key).not.toBe((await readKey("1002")).key);
  });

  it("follows the secret, so a different secret gives a different key", async () => {
    const first = await readKey("1001");
    vi.stubEnv("WORKSPACE_KEY_SECRET", `${SECRET}-rotated`);
    vi.resetModules();
    const { GET } = await import("@/app/api/workspace-key/route");
    const rotated = (await (await GET()).json()) as { key: string };

    expect(rotated.key).not.toBe(first.key);
  });

  it("stays behind the sign-in gate", () => {
    expect(isExemptRoute("/api/workspace-key")).toBe(false);
  });
});
