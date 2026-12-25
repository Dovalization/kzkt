import { describe, expect, it } from "vitest";

import {
  applyConnectionUpdate,
  buildConnectionKey,
  buildPublicConnections,
  buildRefreshedCredential,
  buildSignInConnection,
  canDisconnect,
  findRefreshDueKeys,
  GitProviderCredential,
  GitProviderHost,
  parseConnections,
  REFRESH_WINDOW_MS,
  shouldRefresh,
  toCredential,
  toKeptConnections,
  withConnection,
  withCredential,
  withoutConnection,
} from "@/git-provider/identity";

import type { GitProviderConnection, GitProviderConnections } from "@/git-provider/identity";

/**
 * The rules behind the app's right to act on the provider as you.
 *
 * They are in their own module precisely so that they can be tested at all —
 * `tests/stubs/auth.ts` replaces `@/shared/infra/auth` wholesale, so a decision
 * written into the `jwt` callback would be a decision nothing could reach.
 */

const NOW_MS = 1_700_000_000_000;

type Active = Extract<GitProviderCredential, { kind: "active" }>;

const active = (over: Partial<Active> = {}): Active => {
  const parsed = GitProviderCredential.parse({
    kind: "active",
    accessToken: "gho_first",
    expiresAtMs: NOW_MS + 3_600_000,
    refreshToken: "ghr_first",
    ...over,
  });
  if (parsed.kind !== "active") throw new Error("built an expired credential");
  return parsed;
};

describe("when a credential is due for refresh", () => {
  it("is not, while it has time left", () => {
    expect(shouldRefresh(active(), NOW_MS)).toBe(false);
  });

  it("is, once it is inside the window", () => {
    // A token that expires DURING the request it was fetched for is a token
    // that expired, so the window has to cover the slowest provider round trip.
    expect(shouldRefresh(active({ expiresAtMs: NOW_MS + REFRESH_WINDOW_MS - 1 }), NOW_MS)).toBe(
      true,
    );
  });

  it("is, once it has already gone", () => {
    expect(shouldRefresh(active({ expiresAtMs: NOW_MS - 1 }), NOW_MS)).toBe(true);
  });

  /**
   * Pins the behaviour, and deliberately cannot pin the guard that states it:
   * removing `expiresAtMs !== undefined` leaves this passing, because
   * `undefined - 60000` is `NaN` and `NaN <= now` is false. Checked by
   * mutation, which is how the accident was found — `isRefreshDue` is three
   * refusals now rather than one expression that is right by luck.
   */
  it("never is, for a token with no expiry at all", () => {
    // Absent expiry is not "expire immediately". A GitHub OAuth App token has
    // no lifetime, and an App without expiring user tokens issues the same —
    // treating those as due for a refresh would refresh on every request with nothing to
    // refresh from.
    const forever = GitProviderCredential.parse({ kind: "active", accessToken: "gho_forever" });
    expect(shouldRefresh(forever, NOW_MS + 10 ** 12)).toBe(false);
  });

  it("never is, for one already known to be dead", () => {
    expect(shouldRefresh({ kind: "expired" }, NOW_MS)).toBe(false);
  });

  it("never is, when there is no credential", () => {
    expect(shouldRefresh(undefined, NOW_MS)).toBe(false);
  });
});

describe("what a refresh produces", () => {
  it("takes the new token, and dates it from now rather than from the old expiry", () => {
    const next = buildRefreshedCredential(
      active({ expiresAtMs: NOW_MS - 1 }),
      { access_token: "gho_second", expires_in: 28_800, refresh_token: "ghr_second" },
      NOW_MS,
    );

    expect(next).toEqual({
      kind: "active",
      accessToken: "gho_second",
      expiresAtMs: NOW_MS + 28_800_000,
      refreshToken: "ghr_second",
    });
  });

  it("keeps the old refresh token when the gitProvider sends no new one", () => {
    // A rotating provider sends a new one; a non-rotating provider sends none.
    // Dropping it on the second turns a working credential into one that can
    // never be refreshed again.
    const next = buildRefreshedCredential(active(), { access_token: "gho_second" }, NOW_MS);

    expect(next).toEqual({
      kind: "active",
      accessToken: "gho_second",
      refreshToken: "ghr_first",
    });
  });

  it("carries no expiry when the gitProvider states none", () => {
    expect(
      buildRefreshedCredential(active(), { access_token: "gho_second" }, NOW_MS),
    ).not.toHaveProperty("expiresAtMs");
  });
});

describe("the credential a sign-in establishes", () => {
  it("converts the expiry from seconds, which is the one place the unit changes", () => {
    // Auth.js hands `expires_at` in SECONDS, matching the OAuth response it
    // came from, and every other number here is milliseconds.
    const credential = toCredential({
      access_token: "gho_first",
      expires_at: NOW_MS / 1000 + 28_800,
      refresh_token: "ghr_first",
    });

    expect(credential).toEqual({
      kind: "active",
      accessToken: "gho_first",
      expiresAtMs: NOW_MS + 28_800_000,
      refreshToken: "ghr_first",
    });
  });

  it("is nothing at all when the gitProvider issued no token", () => {
    // The magic link issues none, and its user has an account with no provider
    // identity — which is absence rather than expiry, and reads differently.
    expect(toCredential({})).toBeUndefined();
  });

  it("round-trips through the schema, because it lives in a cookie", () => {
    const credential = toCredential({ access_token: "gho_first", expires_at: 1_700_000_000 });
    expect(GitProviderCredential.parse(JSON.parse(JSON.stringify(credential)))).toEqual(credential);
  });

  it("refuses a shape that is not a credential, which is what a stale cookie is", () => {
    expect(GitProviderCredential.safeParse({ kind: "active" }).success).toBe(false);
    expect(GitProviderCredential.safeParse(undefined).success).toBe(false);
  });
});

/**
 * From here down: the SET, which is what Phase 29.5 added.
 *
 * Everything above describes ONE credential and still does — those rules did
 * not change, they just apply per connection now. What follows is the part that
 * is new: a key that has to include a host, a source that makes exactly one
 * connection undeletable, and a redaction step that is the only thing standing
 * between a token and a browser.
 */

const connection = (over: Partial<GitProviderConnection> = {}): GitProviderConnection => ({
  gitProvider: "github",
  host: "github.com",
  capability: "identity",
  source: "connect",
  credential: active(),
  ...over,
});

const setOf = (...connections: GitProviderConnection[]): GitProviderConnections =>
  connections.reduce(withConnection, {});

describe("a Git provider host", () => {
  it("takes a port from 1 to 65535, which is what a URL can be built from", () => {
    expect(GitProviderHost.parse("gitlab.example.com:8443")).toBe("gitlab.example.com:8443");
    expect(GitProviderHost.safeParse("gitlab.example.com:65535").success).toBe(true);
    expect(GitProviderHost.safeParse("gitlab.example.com:0").success).toBe(false);
    expect(GitProviderHost.safeParse("gitlab.example.com:99999").success).toBe(false);
  });
});

describe("what a connection is keyed by", () => {
  it("includes the host, so two servers of one gitProvider are two connections", () => {
    // The bug this prevents: `github` as a key means an Enterprise Server and
    // github.com overwrite each other, and a migration between them — the case
    // this whole phase exists for — cannot be expressed at all.
    const connections = setOf(
      connection({ gitProvider: "gitlab", host: "gitlab.com" }),
      connection({ gitProvider: "gitlab", host: "git.acme.test" }),
    );

    expect(Object.keys(connections).sort()).toEqual(["gitlab:git.acme.test", "gitlab:gitlab.com"]);
  });

  it("gives the hosted gitProviders their canonical host rather than a special case", () => {
    // A key whose shape depends on which provider it is, is a key every reader has
    // to stop and think about.
    expect(buildConnectionKey("github", "github.com")).toBe("github:github.com");
    expect(buildConnectionKey("gitlab", "gitlab.com")).toBe("gitlab:gitlab.com");
  });

  it("normalises the host, so one server is never two connections", () => {
    const connections = setOf(
      connection({ host: "GitHub.com" }),
      connection({ host: " github.com " }),
    );

    expect(Object.keys(connections)).toEqual(["github:github.com"]);
  });
});

describe("the connection a sign-in establishes", () => {
  it("is the gitProvider you signed in with, already connected", () => {
    // You do not "connect GitHub" after signing in with GitHub. That is asking
    // somebody to say the same thing twice.
    expect(buildSignInConnection("github", { access_token: "gho_first" }, "github.com")).toEqual({
      gitProvider: "github",
      host: "github.com",
      capability: "identity",
      source: "sign-in",
      credential: { kind: "active", accessToken: "gho_first" },
    });
  });

  it("is identity, never repositories, because installation is a second screen", () => {
    // OAuth authorises and installation grants; only the first happened here.
    // Claiming `repos` would send somebody to push a design that cannot be
    // pushed.
    expect(
      buildSignInConnection("github", { access_token: "gho_first" }, "github.com")?.capability,
    ).toBe("identity");
  });

  it("is nothing for a way in that is not a Git gitProvider", () => {
    // SSO and the developer sign-in are identities with no repository anywhere
    // behind them. Auth.js's provider id doubles as ours where they overlap, so
    // this is one question
    // rather than a list of names to keep in step.
    expect(
      buildSignInConnection("sso", { access_token: "oidc_token" }, "github.com"),
    ).toBeUndefined();
    expect(
      buildSignInConnection("dev", { access_token: "whatever" }, "github.com"),
    ).toBeUndefined();
  });

  it("is at the host of the deployment's client, which an Enterprise Server names", () => {
    expect(
      buildSignInConnection("github", { access_token: "ghe_first" }, "ghe.acme.test")?.host,
    ).toBe("ghe.acme.test");
  });

  it("is nothing when the gitProvider issued no token", () => {
    expect(buildSignInConnection("github", {}, "github.com")).toBeUndefined();
  });
});

describe("what a new sign-in keeps of the session before it", () => {
  it("is what the person added, and not the connection of the last sign-in", () => {
    const added = connection({ source: "connect", gitProvider: "gitlab", host: "gitlab.com" });

    expect(
      toKeptConnections({ "github:github.com": connection({ source: "sign-in" }), added }),
    ).toEqual({ added });
  });
});

describe("which connection can be disconnected", () => {
  it("refuses the one you signed in with", () => {
    // Disconnecting it would leave a session whose identity provider it can no
    // longer talk to: signed in, and unable to prove to whom.
    expect(canDisconnect(connection({ source: "sign-in" }))).toBe(false);
  });

  it("allows one that was added afterwards", () => {
    expect(canDisconnect(connection({ gitProvider: "gitlab", host: "gitlab.com" }))).toBe(true);
  });

  it("holds at the update, not only at the button", () => {
    // The rule the UI states has to be true where the write happens — a hidden
    // button is not a defence, because a client is not a trust boundary.
    const connections = setOf(
      connection({ source: "sign-in" }),
      connection({ gitProvider: "gitlab", host: "gitlab.com" }),
    );

    expect(applyConnectionUpdate(connections, { disconnect: "github:github.com" })).toEqual(
      connections,
    );
    expect(
      Object.keys(applyConnectionUpdate(connections, { disconnect: "gitlab:gitlab.com" })),
    ).toEqual(["github:github.com"]);
  });

  it("ignores a key that names nothing, rather than emptying the set", () => {
    const connections = setOf(connection());
    expect(applyConnectionUpdate(connections, { disconnect: "gitlab:nowhere.test" })).toEqual(
      connections,
    );
  });
});

describe("reconnecting the gitProvider you signed in with", () => {
  it("re-authorises it without making it removable", () => {
    // An expired identity connection is reconnected through the ordinary flow,
    // which arrives as `source: "connect"`. If that stuck, the next click
    // would disconnect the session's own identity provider.
    const reconnected = withConnection(
      setOf(connection({ source: "sign-in", credential: { kind: "expired" } })),
      connection({ source: "connect", credential: active({ accessToken: "gho_second" }) }),
    );

    expect(reconnected["github:github.com"]).toEqual({
      gitProvider: "github",
      host: "github.com",
      capability: "identity",
      source: "sign-in",
      credential: active({ accessToken: "gho_second" }),
    });
  });
});

describe("when one gitProvider's credential dies", () => {
  it("leaves every other connection untouched", () => {
    // The claim in one assertion: a revoked GitLab token must not disturb
    // GitHub, and a design whose origin is reachable stays editable while a
    // mirror's credential is dead.
    const connections = setOf(
      connection(),
      connection({ gitProvider: "gitlab", host: "gitlab.com", capability: "repositories" }),
    );

    const after = withCredential(connections, "gitlab:gitlab.com", { kind: "expired" });

    expect(after["gitlab:gitlab.com"]?.credential).toEqual({ kind: "expired" });
    expect(after["github:github.com"]).toEqual(connections["github:github.com"]);
  });

  it("is refreshed alone, so a live connection is not re-fetched", () => {
    const connections = setOf(
      connection({ credential: active({ expiresAtMs: NOW_MS - 1 }) }),
      connection({ gitProvider: "gitlab", host: "gitlab.com" }),
    );

    expect(findRefreshDueKeys(connections, NOW_MS)).toEqual(["github:github.com"]);
  });

  it("removing one leaves the rest", () => {
    const connections = setOf(
      connection(),
      connection({ gitProvider: "gitlab", host: "gitlab.com" }),
    );

    expect(Object.keys(withoutConnection(connections, "github:github.com"))).toEqual([
      "gitlab:gitlab.com",
    ]);
  });
});

describe("what crosses to a client", () => {
  it("carries no credential, in any form", () => {
    // The one assertion this file exists for. `session` is Auth.js's
    // client-facing shape, and the day somebody adds a `SessionProvider` for an
    // unrelated reason, whatever is on it is serialised to a browser.
    const connections = setOf(
      connection({ credential: active({ accessToken: "gho_SECRET", refreshToken: "ghr_SECRET" }) }),
    );

    const serialised = JSON.stringify(buildPublicConnections(connections));

    expect(serialised).not.toContain("gho_SECRET");
    expect(serialised).not.toContain("ghr_SECRET");
    expect(serialised).not.toContain("accessToken");
  });

  it("carries what a surface needs to tell three states apart", () => {
    // Connected-with-repositories, connected-without, and expired need three
    // different actions — a list that cannot distinguish them sends people to
    // the wrong button.
    expect(buildPublicConnections(setOf(connection({ source: "sign-in" })))).toEqual([
      {
        connectionKey: "github:github.com",
        gitProvider: "github",
        host: "github.com",
        capability: "identity",
        source: "sign-in",
        credentialStatus: "active",
      },
    ]);
  });

  it("puts the one you signed in with first, and is otherwise stable", () => {
    // A list that reorders itself between renders reads as a bug, and the one
    // you signed in with is the one the user is looking for.
    const connections = setOf(
      connection({ gitProvider: "gitlab", host: "gitlab.com" }),
      connection({ gitProvider: "gitlab", host: "git.acme.test" }),
      connection({ source: "sign-in" }),
    );

    expect(buildPublicConnections(connections).map((summary) => summary.connectionKey)).toEqual([
      "github:github.com",
      "gitlab:git.acme.test",
      "gitlab:gitlab.com",
    ]);
  });
});

describe("the set as it comes off a cookie", () => {
  it("round-trips, because that is where it lives", () => {
    const connections = setOf(
      connection(),
      connection({ gitProvider: "gitlab", host: "gitlab.com" }),
    );

    expect(parseConnections(JSON.parse(JSON.stringify(connections)))).toEqual(connections);
  });

  it("drops a shape it cannot parse rather than throwing", () => {
    // What reaches here is a cookie the browser has been carrying since
    // whenever. A throw would be a signed-in user who cannot load a page, over
    // a field whose worst case is reconnecting a provider.
    expect(parseConnections({ "github:github.com": { gitProvider: "bitbucket" } })).toEqual({});
    expect(parseConnections(undefined)).toEqual({});
    expect(parseConnections("not an object")).toEqual({});
  });

  it("reads an old-shaped cookie as an empty set, not an error", () => {
    const oldConnection = {
      gitProvider: "github",
      host: "github.com",
      capability: "repos",
      origin: "connected",
      credential: { kind: "active", accessToken: "gho_old" },
    };
    const oldToken: Record<string, unknown> = {
      gitProviders: { "github:github.com": oldConnection },
    };

    expect(parseConnections(oldToken["connections"])).toEqual({});
    expect(parseConnections({ "github:github.com": oldConnection })).toEqual({});
  });

  it("refuses an update it cannot parse, rather than emptying the set", () => {
    const connections = setOf(connection());
    expect(applyConnectionUpdate(connections, { connect: { gitProvider: "bitbucket" } })).toEqual(
      connections,
    );
    expect(applyConnectionUpdate(connections, undefined)).toEqual(connections);
  });
});
