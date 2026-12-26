import { NextRequest } from "next/server";

import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { GATED_PATHS, OPEN_PATHS, UNKNOWN_PATHS } from "./proxy-paths";

import type { NextResponse } from "next/server";

/**
 * The gate itself, on a request with no session and on one with a session. Auth.js is the only part
 * that these stand in for: it reads the session, and the rest is ours.
 */

vi.mock("next-auth", () => ({ default: () => ({ auth: (gate: unknown) => gate }) }));
vi.mock("@/shared/infra/auth.config", () => ({ default: {} }));

import { config, proxy } from "@/proxy";
import { isExemptRoute, isKnownRoute } from "@/proxy-exemptions";

const ORIGIN = "https://kzkt.example";
type Gate = (request: NextRequest & { auth: unknown }) => NextResponse;

const send = (address: string, auth: unknown = null) =>
  (proxy as unknown as Gate)(Object.assign(new NextRequest(`${ORIGIN}${address}`), { auth }));

/** How Next tells itself what to do with a request, and where another page answers it. */
const REWRITE_HEADER = "x-middleware-rewrite";
const isLetThrough = (response: NextResponse): boolean =>
  response.headers.get("x-middleware-next") === "1";

/** The page that the sign-in would go back to, or nothing where the gate let the request through. */
const readReturn = (address: string): string | null => {
  const location = send(address).headers.get("location");
  if (location === null) return null;
  const destination = new URL(location);
  expect(destination.origin).toBe(ORIGIN);
  expect(destination.pathname).toBe("/sign-in");
  expect([...destination.searchParams.keys()]).toEqual(["callbackUrl"]);
  return destination.searchParams.get("callbackUrl");
};

/** A URL resolves its dots before anybody sends it, so a path that ends in them never arrives. */
const REQUESTED_PATHS = GATED_PATHS.filter((path) => !path.endsWith("/.."));

/** A query never opens or closes the gate, whatever it holds. */
const QUERIES = ["?branch=feat%2Fx", "?callbackUrl=%2Fsign-in", "?x=1&y=/sign-in"];

describe("a request with no session", () => {
  it.each(REQUESTED_PATHS)("goes from %s to sign-in, and back with its query", (path) => {
    expect(readReturn(path)).toBe(path);
    for (const query of QUERIES) expect(readReturn(`${path}${query}`)).toBe(`${path}${query}`);
  });

  it.each(OPEN_PATHS)("is let through at %s, with a query and without", (path) => {
    for (const address of [path, ...QUERIES.map((query) => `${path}${query}`)]) {
      expect(readReturn(address)).toBeNull();
      expect(isLetThrough(send(address))).toBe(true);
    }
  });

  // Not `/_not-found`: on Vercel a rewrite there answers 200, which no local server shows.
  it.each(UNKNOWN_PATHS)("gets the not-found page at %s, and never the address itself", (path) => {
    for (const address of [path, ...QUERIES.map((query) => `${path}${query}`)]) {
      expect(readReturn(address)).toBeNull();
      expect(isLetThrough(send(address))).toBe(false);
      expect(send(address).headers.get(REWRITE_HEADER)).toBe(`${ORIGIN}/_no-page`);
    }
  });

  it.each(["/api/nothing-here", "/api/git"])("is still refused at %s, an API path", (path) => {
    expect(send(path).status).toBe(401);
  });

  it.each(["/api/git/github.com/acme/designs.git/info/refs", "/api/workspace-key"])(
    "is refused at %s and not redirected, with a query and without",
    (path) => {
      for (const address of [path, ...QUERIES.map((query) => `${path}${query}`)]) {
        expect(send(address).status).toBe(401);
        expect(send(address).headers.get("location")).toBeNull();
      }
    },
  );

  it("does not copy the one-time code of a connection into the address of the sign-in page", () => {
    expect(readReturn("/connect/github/callback?code=secret&state=secret")).toBe(
      "/connect/github/callback",
    );
    expect(readReturn("/connect/github/installed?setup_action=install")).toBe(
      "/connect/github/installed",
    );
  });

  it("keeps the path alone where the query is longer than an address may be", () => {
    expect(readReturn(`/designs?x=${"a".repeat(3000)}`)).toBe("/designs");
  });

  it("holds another site in a query as text, and goes back to this one", () => {
    const back = readReturn("/designs?next=https%3A%2F%2Fevil.test") ?? "";

    expect(new URL(back, ORIGIN).origin).toBe(ORIGIN);
    expect(new URL(back, ORIGIN).pathname).toBe("/designs");
  });
});

describe("the paths that the gate sees", () => {
  const isGated = (path: string): boolean =>
    config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(path));

  it("leaves out the icon that a browser asks for before it signs in", () => {
    expect(isGated("/favicon.ico")).toBe(false);
  });

  it("has every page of the app, and the other icons", () => {
    for (const path of ["/designs", "/connections", "/icon.svg", "/apple-icon.png"]) {
      expect(isGated(path), path).toBe(true);
    }
  });
});

/** Every page and route under `src/app`, as an address: `[name]` is one part, `[...name]` is two. */
const listAppRoutes = (): string[] => {
  const appFolder = path.join(import.meta.dirname, "../../src/app");
  const files = readdirSync(appFolder, { recursive: true, encoding: "utf8" });
  return files
    .filter((file) => /(?:^|\/)(?:page\.tsx|route\.ts)$/.test(file))
    .map((file) => `/${path.dirname(file)}`.replace(/\/\.$/, "/"))
    .filter((address) => address !== "/api" && !address.startsWith("/api/"))
    .map((address) => address.replace(/\[\.\.\.[^\]]+\]/g, "a/b").replace(/\[[^\]]+\]/g, "x"));
};

describe("each route of the app, with no session", () => {
  const routes = listAppRoutes();

  it("finds the routes on disk", () => {
    expect(routes).toEqual(expect.arrayContaining(["/", "/connections", "/designs/a/b"]));
  });

  it.each(routes)("%s has a shape, and is open or goes to sign-in", (address) => {
    expect(isKnownRoute(address)).toBe(true);
    expect(readReturn(address)).toBe(isExemptRoute(address) ? null : address);
  });
});

describe("a request with a session", () => {
  it.each([...GATED_PATHS, ...UNKNOWN_PATHS, "/api/workspace-key"])(
    "is let through at %s",
    (path) => {
      expect(send(path, { user: { id: "ada" } }).headers.get("location")).toBeNull();
      expect(send(path, { user: { id: "ada" } }).status).toBe(200);
      expect(isLetThrough(send(path, { user: { id: "ada" } }))).toBe(true);
    },
  );
});
