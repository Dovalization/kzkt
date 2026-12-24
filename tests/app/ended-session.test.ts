import { type NextFetchEvent, NextRequest } from "next/server";
import { encode } from "next-auth/jwt";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  readSignOutMark,
  SESSION_MAX_AGE_S,
  SIGN_OUT_MARK,
  SIGN_OUT_MARK_MAX_AGE_S,
} from "@/shared/infra/sign-out-mark";

import type { JWT } from "next-auth/jwt";

/**
 * A session that a sign-out ended, sent again by the browser.
 *
 * Auth.js writes the session cookie on each answer, so an answer that is on its way during a
 * sign-out puts the ended session back. Every reader of the session must refuse it. These run the
 * real Auth.js, the real gate and the real routes, over the cookies of one browser.
 */

const SECRET = "a-secret-long-enough-to-be-a-real-one-0123456789";
const APP = "https://kzkt.example";
const SESSION_COOKIE = "__Secure-authjs.session-token";
const SIGNED_IN_AT_MS = 1_700_000_000_000;
const SIGNED_OUT_AT_MS = SIGNED_IN_AT_MS + 60_000;
const ACCESS_TOKEN = "a-token-of-the-git-provider";

interface SetCookie {
  value: string;
  options: Record<string, unknown>;
}

const browser = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
const written = vi.hoisted(() => new Map<string, SetCookie>());

const toCookieHeader = (): string =>
  [...browser.cookies].map(([name, value]) => `${name}=${value}`).join("; ");

vi.mock("next/headers", () => ({
  headers: () =>
    Promise.resolve(
      new Headers({
        cookie: [...browser.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
        host: "kzkt.example",
        "x-forwarded-proto": "https",
      }),
    ),
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const value = browser.cookies.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string, options: Record<string, unknown>) => {
        written.set(name, { value, options });
        if (value === "") browser.cookies.delete(name);
        else browser.cookies.set(name, value);
      },
    }),
}));

vi.hoisted(() => {
  Object.assign(process.env, {
    AUTH_SECRET: "a-secret-long-enough-to-be-a-real-one-0123456789",
    AUTH_TRUST_HOST: "true",
    AUTH_GITHUB_ID: "client-id",
    AUTH_GITHUB_SECRET: "client-secret",
    WORKSPACE_KEY_SECRET: "a-workspace-secret-of-at-least-thirty-two-chars",
    NODE_ENV: "development",
    DEV_SIGN_IN: "1",
  });
  delete process.env["AUTH_URL"];
});

// The suite stands in for this module, and these tests are about the real one.
vi.mock("@/shared/infra/auth", async () => await vi.importActual("../../src/shared/infra/auth"));

const upstream = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ installations: [] })));

const setSession = async (claims: JWT): Promise<void> => {
  const token = {
    sub: "ada",
    name: "Ada",
    email: "ada@example.test",
    login: "ada",
    connections: {
      "github:github.com": {
        gitProvider: "github",
        host: "github.com",
        capability: "repositories",
        source: "connect",
        credential: { kind: "active", accessToken: ACCESS_TOKEN },
      },
    },
    ...claims,
  };
  const cookie = await encode({
    token,
    secret: SECRET,
    salt: SESSION_COOKIE,
    maxAge: SESSION_MAX_AGE_S,
  });
  browser.cookies.set(SESSION_COOKIE, cookie);
};

const setMark = (signedOutAtMs: number | string): void => {
  browser.cookies.set(SIGN_OUT_MARK, String(signedOutAtMs));
};

const toRequest = (path: string): NextRequest =>
  new NextRequest(`${APP}${path}`, {
    headers: { cookie: toCookieHeader(), "x-forwarded-proto": "https", host: "kzkt.example" },
  });

const passGate = async (path: string): Promise<Response> => {
  const { proxy } = await import("@/proxy");
  const answer = await proxy(toRequest(path), {} as NextFetchEvent);
  return answer ?? new Response();
};

const forGitHub = { params: Promise.resolve({ gitProvider: "github" }) };

type Access = "open" | "refused";

/** A redirect to the sign-in is a refusal; any other place or answer is not. */
const byRedirect = (answer: Response): Access =>
  answer.headers.get("location") === `${APP}/sign-in` ? "refused" : "open";

const toAccess = (isOpen: boolean): Access => (isOpen ? "open" : "refused");

/** Each file that reads the session, and what it gives the session of this browser. */
const READERS: Record<string, () => Promise<Access>> = {
  "src/app/actions.ts": async () => {
    const { disconnectGitProvider } = await import("@/app/actions");
    const answer = await disconnectGitProvider("no-such-connection");
    return toAccess(answer.success || answer.error.code !== "signed-out");
  },
  "src/app/designs/actions.ts": async () => {
    const { fetchPublishTargets } = await import("@/app/designs/actions");
    const answer = await fetchPublishTargets();
    return toAccess(answer.success || answer.error.code !== "signed-out");
  },
  "src/app/designs/session-store.ts": async () => {
    const { readSessionStore } = await import("@/app/designs/session-store");
    return toAccess((await readSessionStore()).kind === "account");
  },
  "src/app/api/workspace-key/route.ts": async () => {
    const { GET } = await import("@/app/api/workspace-key/route");
    return toAccess((await GET()).ok);
  },
  "src/app/api/git/[...path]/route.ts": async () => {
    const { GET } = await import("@/app/api/git/[...path]/route");
    const path = ["github.com", "acme", "designs.git", "info", "refs"];
    const request = toRequest(`/api/git/${path.join("/")}?service=git-upload-pack`);
    const answer = await GET(request, { params: Promise.resolve({ path }) });
    return toAccess(answer.ok);
  },
  "src/app/api/auth/[...nextauth]/route.ts": async () => {
    const { GET } = await import("@/app/api/auth/[...nextauth]/route");
    const answer = await GET(toRequest("/api/auth/session"));
    return toAccess((await answer.json()) !== null);
  },
  "src/app/connect/[gitProvider]/route.ts": async () => {
    const { GET } = await import("@/app/connect/[gitProvider]/route");
    return byRedirect(await GET(toRequest("/connect/github"), forGitHub));
  },
  "src/app/connect/[gitProvider]/repositories/route.ts": async () => {
    const { GET } = await import("@/app/connect/[gitProvider]/repositories/route");
    return byRedirect(await GET(toRequest("/connect/github/repositories"), forGitHub));
  },
  "src/app/connect/[gitProvider]/callback/route.ts": async () => {
    const { GET } = await import("@/app/connect/[gitProvider]/callback/route");
    return byRedirect(await GET(toRequest("/connect/github/callback"), forGitHub));
  },
  "src/app/connect/[gitProvider]/installed/route.ts": async () => {
    const { GET } = await import("@/app/connect/[gitProvider]/installed/route");
    return byRedirect(await GET(toRequest("/connect/github/installed"), forGitHub));
  },
  "src/proxy.ts": async () => byRedirect(await passGateWithoutReturn("/designs")),
  "src/git-provider/storage/connections.ts": async () => {
    const { findConnectionByHost } = await import("@/git-provider/storage/connections");
    return toAccess((await findConnectionByHost("github.com")) !== undefined);
  },
};

/** The gate adds the way back to the address of the sign-in, which is not what these ask. */
const passGateWithoutReturn = async (path: string): Promise<Response> => {
  const answer = await passGate(path);
  const location = answer.headers.get("location");
  if (location !== null) answer.headers.set("location", location.split("?")[0] ?? "");
  return answer;
};

/** Pages and one component, which draw. They read the session through the two functions below. */
const DRAWN_READERS = [
  "src/app/connections/page.tsx",
  "src/app/designs/local/[store]/page.tsx",
  "src/app/scenarios/[id]/page.tsx",
  "src/components/auth/account-panel.tsx",
];

const READS_THE_SESSION =
  /from "@\/shared\/infra\/(?:auth|session-token)"|from "@\/shared\/infra\/auth\.config"/;

const listSourceFiles = (): string[] =>
  readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !path.startsWith("shared/infra/"))
    .map((path) => join("src", path));

beforeEach(async () => {
  browser.cookies.clear();
  written.clear();
  upstream.mockClear();
  vi.stubGlobal("fetch", upstream);
  await setSession({ signedInAtMs: SIGNED_IN_AT_MS });
});

describe("the readers of the session", () => {
  it("are all in this file", () => {
    const readers = listSourceFiles().filter((path) =>
      READS_THE_SESSION.test(readFileSync(path, "utf8")),
    );

    expect(readers.sort()).toEqual([...Object.keys(READERS), ...DRAWN_READERS].sort());
  });

  it.each(Object.entries(READERS))("%s opens for a session", async (_file, read) => {
    expect(await read()).toBe("open");
  });

  it.each(Object.entries(READERS))("%s refuses a session that ended", async (_file, read) => {
    setMark(SIGNED_OUT_AT_MS);

    expect(await read()).toBe("refused");
  });

  it("answer the pages and the account panel the same way", async () => {
    const { auth, currentUser } = await import("@/shared/infra/auth");
    expect((await currentUser())?.id).toBe("ada");
    expect(await auth()).not.toBeNull();

    setMark(SIGNED_OUT_AT_MS);

    expect(await currentUser()).toBeNull();
    expect(await auth()).toBeNull();
  });
});

describe("the credential of a Git provider in a session that ended", () => {
  it("never leaves for the Git provider", async () => {
    setMark(SIGNED_OUT_AT_MS);

    await READERS["src/app/api/git/[...path]/route.ts"]?.();

    expect(upstream).not.toHaveBeenCalled();
  });

  it("is not kept by a change of the connections", async () => {
    setMark(SIGNED_OUT_AT_MS);
    const { unstable_update } = await import("@/shared/infra/auth");

    expect(await unstable_update({ disconnect: "no-such-connection" })).toBeNull();
    expect(browser.cookies.has(SESSION_COOKIE)).toBe(false);
  });
});

describe("which sessions a sign-out ends", () => {
  it.each([
    ["a session from before the time of the sign-in was kept, with no mark", {}, undefined, "open"],
    ["the same with a mark", {}, SIGNED_OUT_AT_MS, "refused"],
    [
      "one that began after the mark",
      { signedInAtMs: SIGNED_OUT_AT_MS + 1 },
      SIGNED_OUT_AT_MS,
      "open",
    ],
    [
      "one that began at the time of the mark",
      { signedInAtMs: SIGNED_OUT_AT_MS },
      SIGNED_OUT_AT_MS,
      "refused",
    ],
    ["one with a time that is not a number", { signedInAtMs: "9e99" }, SIGNED_OUT_AT_MS, "refused"],
  ] as const)("%s", async (_name, claims, mark, access) => {
    await setSession(claims);
    if (mark !== undefined) setMark(mark);

    expect(await READERS["src/proxy.ts"]?.()).toBe(access);
  });

  it("reads no mark from a value that is not a time", () => {
    for (const value of ["", "soon", "-5", "1.5", "1e3"]) {
      expect(readSignOutMark({ get: () => ({ value }) })).toBeUndefined();
    }
  });
});

describe("the gate, for a session that ended", () => {
  it("takes the cookie away and does not renew it", async () => {
    setMark(SIGNED_OUT_AT_MS);

    const answer = await passGate("/designs");

    const cookies = answer.headers.getSetCookie().filter((each) => each.includes(SESSION_COOKIE));
    expect(cookies).not.toHaveLength(0);
    for (const cookie of cookies) expect(cookie).toMatch(new RegExp(`${SESSION_COOKIE}=;`));
  });
});

describe("a sign-out", () => {
  it("leaves a mark that outlives a session, with the attributes of the session cookie", async () => {
    const { signOutOfAccount } = await import("@/app/actions");
    const before = Date.now();

    await signOutOfAccount();

    expect(browser.cookies.has(SESSION_COOKIE)).toBe(false);
    const mark = written.get(SIGN_OUT_MARK);
    expect(Number(mark?.value)).toBeGreaterThanOrEqual(before);
    expect(mark?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: true,
      maxAge: SIGN_OUT_MARK_MAX_AGE_S,
    });
    expect(SIGN_OUT_MARK_MAX_AGE_S).toBeGreaterThan(SESSION_MAX_AGE_S);
  });

  it.each([
    ["puts the session cookie back", SIGNED_IN_AT_MS],
    ["puts back a session of a server whose clock is a minute ahead", Date.now() + 60_000],
  ])("holds when a late answer %s", async (_name, signedInAtMs) => {
    const { signOutOfAccount } = await import("@/app/actions");
    await setSession({ signedInAtMs });
    const late = browser.cookies.get(SESSION_COOKIE) ?? "";

    await signOutOfAccount();
    browser.cookies.set(SESSION_COOKIE, late);

    expect(await READERS["src/app/api/workspace-key/route.ts"]?.()).toBe("refused");
  });
});

describe("a sign-in after a sign-out", () => {
  const signInAgain = async (): Promise<void> => {
    const { signInAsDeveloper } = await import("@/app/actions");
    const form = new FormData();
    form.set("email", "ada@example.test");
    // Next ends a redirect with a throw.
    await signInAsDeveloper("/designs", null, form).catch((error: unknown) => {
      if (!(error instanceof Error) || !error.message.includes("NEXT_REDIRECT")) throw error;
    });
  };

  it.each([
    ["in the same millisecond", () => Date.now()],
    ["on a server whose clock is a minute behind", () => Date.now() + 60_000],
  ])("works at once, %s", async (_name, signedOutAtMs) => {
    browser.cookies.delete(SESSION_COOKIE);
    setMark(signedOutAtMs());

    await signInAgain();

    expect(browser.cookies.has(SESSION_COOKIE)).toBe(true);
    for (const read of Object.values(READERS).slice(0, 4)) expect(await read()).toBe("open");
    expect(await READERS["src/proxy.ts"]?.()).toBe("open");
  });
});
