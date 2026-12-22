import { beforeEach, describe, expect, it, vi } from "vitest";

import type { NextRequest, NextResponse } from "next/server";

/**
 * Where each route of the connect flow sends a person, and what it leaves in the browser. The Git
 * provider is the only part that these stand in for.
 */

const SECRET = "a-secret-long-enough-to-be-a-real-one-0123456789";
const APP = "http://localhost:3000";
const DESIGN = "/designs/github.com/acme/designs/-/checkout?branch=feat%2Fx";
const INSTALL_URL = "https://github.com/apps/kzkt/installations/new";

const updateSession = vi.fn();
const listRepositories = vi.fn();
const exchangeCode = vi.fn();

vi.mock("@/shared/infra/auth", () => ({
  auth: () => Promise.resolve({ user: { id: "ada" } }),
  unstable_update: (update: unknown) => updateSession(update) as unknown,
}));
vi.mock("@/git-provider/storage/credential-exchange", () => ({
  exchangeCode: () => exchangeCode() as unknown,
}));
vi.mock("@/git-provider/storage/git-provider-port", () => ({
  createGitProviderPort: () => ({ listRepositories: () => listRepositories() as unknown }),
}));
vi.mock("@/git-provider/storage/connections", () => ({
  findConnectionByKey: () =>
    Promise.resolve({
      gitProvider: "github",
      host: "github.com",
      capability: "identity",
      source: "connect",
      credential: { kind: "active", accessToken: "token" },
    }),
}));

type Route = (
  request: NextRequest,
  context: { params: Promise<{ gitProvider: string }> },
) => Promise<NextResponse>;

const go = async (route: Route, path: string, cookies: Record<string, string> = {}) => {
  const { NextRequest: Request } = await import("next/server");
  const request = new Request(`${APP}${path}`, {
    headers: {
      cookie: Object.entries(cookies)
        .map(([name, value]) => `${name}=${value}`)
        .join("; "),
    },
  });
  const answer = await route(request, { params: Promise.resolve({ gitProvider: "github" }) });
  return {
    to: (answer.headers.get("location") ?? "").replace(APP, ""),
    cookie: (name: string) => answer.cookies.get(name)?.value,
  };
};

const start = async (path: string) =>
  go((await import("@/app/connect/[gitProvider]/route")).GET, path);
const choose = async (path: string) =>
  go((await import("@/app/connect/[gitProvider]/repositories/route")).GET, path);
const comeBackFromInstall = async (
  cookies: Record<string, string>,
  setupAction: "install" | "request" = "install",
) =>
  go(
    (await import("@/app/connect/[gitProvider]/installed/route")).GET,
    `/connect/github/installed?setup_action=${setupAction}`,
    cookies,
  );

/** Starts a connection at `path`, and comes back from the consent page with `answer`. */
const connect = async (path: string, answer: "code=abc" | "error=access_denied") => {
  const started = await start(path);
  const state = new URL(started.to).searchParams.get("state") ?? "";
  return go(
    (await import("@/app/connect/[gitProvider]/callback/route")).GET,
    `/connect/github/callback?${answer}&state=${state}`,
    { "kzkt.connect": started.cookie("kzkt.connect") ?? "" },
  );
};

const startingAt = (returnTo: string) => `/connect/github?returnTo=${encodeURIComponent(returnTo)}`;
const listing = (count: number) => ({ kind: "listed", repositories: Array(count).fill({}) });

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("AUTH_SECRET", SECRET);
  vi.stubEnv("AUTH_GITHUB_ID", "client");
  vi.stubEnv("AUTH_GITHUB_SECRET", "client-value");
  vi.stubEnv("AUTH_GITHUB_APP_SLUG", "kzkt");
  updateSession.mockReset();
  exchangeCode.mockResolvedValue({ kind: "active", accessToken: "token" });
  listRepositories.mockResolvedValue(listing(1));
});

describe("a connection", () => {
  it("comes back to the page that it started from, its branch included", async () => {
    const end = await connect(startingAt(DESIGN), "code=abc");

    expect(end.to).toBe(DESIGN);
    expect(end.cookie("kzkt.connect")).toBe("");
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it("keeps the way back out of the address that goes to the Git provider", async () => {
    expect((await start(startingAt(DESIGN))).to).not.toContain("returnTo");
    expect((await start(startingAt(DESIGN))).to).not.toContain("checkout");
  });

  it("goes back with no message where the person cancels", async () => {
    const end = await connect(startingAt(DESIGN), "error=access_denied");

    expect(end.to).toBe(DESIGN);
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("ends at Connections, as before, where it did not say how to come back", async () => {
    expect((await connect("/connect/github", "code=abc")).to).toBe("/connections");
    expect((await connect("/connect/github", "error=access_denied")).to).toBe(
      "/connections?error=declined",
    );
  });

  it("ends at Connections where the address to come back to is another site", async () => {
    expect((await connect(startingAt("//evil.test"), "code=abc")).to).toBe("/connections");
  });

  it("says at Connections that it failed, whatever it started from", async () => {
    exchangeCode.mockResolvedValue(undefined);
    expect((await connect(startingAt(DESIGN), "code=abc")).to).toBe("/connections?error=exchange");
  });
});

describe("the choice of repositories", () => {
  it("follows a connection in the same trip where none is chosen, and then comes back", async () => {
    listRepositories.mockResolvedValue(listing(0));
    const connected = await connect(startingAt(DESIGN), "code=abc");
    expect(connected.to).toBe(INSTALL_URL);

    const end = await comeBackFromInstall({
      "kzkt.connect-return": connected.cookie("kzkt.connect-return") ?? "",
    });
    expect(end.to).toBe(DESIGN);
    expect(end.cookie("kzkt.connect-return")).toBe("");
  });

  it("does not follow a connection from Connections, or one that cannot list", async () => {
    listRepositories.mockResolvedValue(listing(0));
    expect((await connect("/connect/github", "code=abc")).to).toBe("/connections");

    listRepositories.mockResolvedValue({ kind: "unavailable" });
    expect((await connect(startingAt(DESIGN), "code=abc")).to).toBe(DESIGN);
  });

  it("comes back to the page that a link started it from", async () => {
    const left = await choose(
      `/connect/github/repositories?host=github.com&returnTo=${encodeURIComponent(DESIGN)}`,
    );
    expect(left.to).toBe(INSTALL_URL);

    const cookies = { "kzkt.connect-return": left.cookie("kzkt.connect-return") ?? "" };
    expect((await comeBackFromInstall(cookies)).to).toBe(DESIGN);
  });

  it("forgets the way back of an earlier trip, and ends at the host as before", async () => {
    const left = await choose("/connect/github/repositories?host=github.com");

    expect(left.cookie("kzkt.connect-return")).toBe("");
    expect((await comeBackFromInstall({})).to).toBe("/designs/github.com");
  });

  it("says that a request waits for an owner, on the page that the trip started from", async () => {
    const left = await choose(
      `/connect/github/repositories?host=github.com&returnTo=${encodeURIComponent(DESIGN)}`,
    );
    const cookies = { "kzkt.connect-return": left.cookie("kzkt.connect-return") ?? "" };

    const requested = await comeBackFromInstall(cookies, "request");
    expect(requested.to).toBe(DESIGN);
    expect(requested.cookie("kzkt.connect-notice")).toBe("request-sent");
    expect((await comeBackFromInstall(cookies)).cookie("kzkt.connect-notice")).toBeUndefined();
  });

  it("says nothing about a request where the trip did not start here", async () => {
    const answer = await comeBackFromInstall({}, "request");

    expect(answer.cookie("kzkt.connect-notice")).toBeUndefined();
  });

  it("sends nobody to a host that this deployment has no client for", async () => {
    expect((await choose("/connect/github/repositories?host=evil.test")).to).toBe(
      "/connections?error=bad-host",
    );
  });
});
