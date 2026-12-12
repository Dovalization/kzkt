import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const importEnv = async () => (await import("@/shared/infra/env")).env;

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("AUTH_SECRET", undefined);
  vi.stubEnv("AUTH_GITHUB_ID", undefined);
  vi.stubEnv("WORKSPACE_KEY_SECRET", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("an environment copied from .env.example", () => {
  it("reads an empty AUTH_GITHUB_ID as unset", async () => {
    vi.stubEnv("AUTH_GITHUB_ID", "");

    const env = await importEnv();

    expect(env.AUTH_GITHUB_ID).toBeUndefined();
  });

  it("reads an empty WORKSPACE_KEY_SECRET as unset", async () => {
    vi.stubEnv("WORKSPACE_KEY_SECRET", "");

    const env = await importEnv();

    expect(env.WORKSPACE_KEY_SECRET).toBeUndefined();
  });

  it("reads an empty AUTH_SECRET as unset", async () => {
    vi.stubEnv("AUTH_SECRET", "");

    const env = await importEnv();

    expect(env.AUTH_SECRET).toBeUndefined();
  });
});

describe("a value that is set", () => {
  it("keeps a GitHub client id", async () => {
    vi.stubEnv("AUTH_GITHUB_ID", "client-id");

    const env = await importEnv();

    expect(env.AUTH_GITHUB_ID).toBe("client-id");
  });

  it("still refuses a WORKSPACE_KEY_SECRET that is too short, and names it", async () => {
    vi.stubEnv("WORKSPACE_KEY_SECRET", "too-short");

    await expect(importEnv()).rejects.toThrow(
      /WORKSPACE_KEY_SECRET: must be at least 32 characters/,
    );
  });

  it("still refuses an AUTH_SECRET that is too short, and names it", async () => {
    vi.stubEnv("AUTH_SECRET", "changeme");

    await expect(importEnv()).rejects.toThrow(/AUTH_SECRET: must be at least 32 characters/);
  });
});
