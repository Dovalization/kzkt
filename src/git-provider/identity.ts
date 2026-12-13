import { z } from "zod";

/**
 * What the app knows about its right to act on a Git provider as you.
 *
 * **Pure, and in its own module for a reason that is about tests rather than
 * taste.** `tests/stubs/auth.ts` replaces `@/shared/infra/auth` wholesale,
 * because the real module imports `next-auth`, which resolves `next/server`
 * through an export condition only Next's bundler sets up. Anything with rules
 * in it that lived there would be untestable by construction — so the rules
 * live here and `auth.ts` keeps only the wiring.
 *
 * Nothing here performs a refresh. It decides WHETHER one is due and folds the
 * answer back in; the fetch belongs to the module that already talks to the
 * outside.
 */

/**
 * A place repositories live, and the app can hold a connection to.
 *
 * **Not Auth.js's "provider", which is a way of signing in.** The two words
 * overlap on GitHub and nowhere else — GitLab is a Git provider nobody signs in
 * with here, and the OIDC issuer is a sign-in provider with no repositories
 * behind it. Spelled `gitProvider` everywhere, never bare, so which one is
 * meant is never a question the reader has to answer from context.
 *
 * The identifiers double as Auth.js provider ids where they DO overlap, which
 * is what lets `buildSignInConnection` decide by parsing rather than by keeping a
 * list of names in step.
 */
export const GitProvider = z.enum(["github", "gitlab"]);
export type GitProvider = z.infer<typeof GitProvider>;

/**
 * Where a Git provider answers when nobody says otherwise — a DEFAULT, never a
 * constant.
 *
 * GitHub Enterprise Server is not `api.github.com`: it answers at
 * `https://<host>/api/v3` on infrastructure the customer runs. So a host is not
 * a GitLab quirk to be handled once GitLab arrives; it is the norm for the
 * enterprise this is built for, on either provider.
 */
export const DEFAULT_GIT_PROVIDER_HOST: Record<GitProvider, string> = {
  github: "github.com",
  gitlab: "gitlab.com",
};

const hasPortInRange = (host: string): boolean => {
  const port = host.split(":")[1];
  return port === undefined || (Number(port) >= 1 && Number(port) <= 65_535);
};

/**
 * A bare host, normalised, because it is half of a key.
 *
 * `github.com` and `HTTPS://GitHub.com/` naming two different connections is
 * exactly the bug a key exists to prevent, so the scheme and the path are not
 * accepted-and-stripped — they are refused. Anything that reaches here comes
 * from a query string, and a host that is really a URL is a caller getting the
 * shape wrong rather than a user typing loosely.
 */
export const GitProviderHost = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .string()
      .regex(
        /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/,
        "A Git provider host is a hostname, with no scheme and no path",
      )
      .refine(hasPortInRange, "A Git provider host's port is 1 to 65535"),
  );

/**
 * What a connection lets the app do, which is not the same as whether it
 * exists.
 *
 * A GitHub App splits authorisation into two user actions on two consent
 * screens: OAuth says who you are, INSTALLATION grants access to repositories
 * you pick. Only the first happens at sign-in — so "connected" and "usable" are
 * different states, and collapsing them would make the app tell a signed-in
 * user that GitHub is not connected, which is false and sends them to the wrong
 * button.
 */
export const GitProviderCapability = z.enum(["identity", "repositories"]);
export type GitProviderCapability = z.infer<typeof GitProviderCapability>;

/**
 * How a connection came to exist, which is the whole of the rule that one of
 * them cannot be removed.
 *
 * Kept ON the connection rather than as a key named elsewhere on the token: a
 * cross-reference can dangle, and a token that names a connection it does not
 * hold would have to be either repaired or thrown away on every read.
 */
export const ConnectionSource = z.enum(["sign-in", "connect"]);
export type ConnectionSource = z.infer<typeof ConnectionSource>;

/**
 * A credential, or the reason there is not one: `expired` (its time ran out), `revoked` (the Git
 * provider refused it) or `unavailable` (the Git provider is not configured here).
 *
 * Each is a state rather than an absence: a user whose refresh token was revoked, by uninstalling
 * the App, still has an account and designs. The fix is to reconnect, not to sign out.
 */
export const GitProviderCredential = z.union([
  z.object({
    kind: z.literal("active"),
    accessToken: z.string(),
    /** Epoch milliseconds. Absent for a token that does not expire. */
    expiresAtMs: z.number().optional(),
    refreshToken: z.string().optional(),
  }),
  z.object({ kind: z.literal("expired") }),
  z.object({ kind: z.literal("revoked") }),
  z.object({ kind: z.literal("unavailable") }),
]);
export type GitProviderCredential = z.infer<typeof GitProviderCredential>;

/** One provider, one host, and the right the app holds on it. */
export const GitProviderConnection = z.object({
  gitProvider: GitProvider,
  host: GitProviderHost,
  capability: GitProviderCapability,
  source: ConnectionSource,
  credential: GitProviderCredential,
});
export type GitProviderConnection = z.infer<typeof GitProviderConnection>;

/**
 * Everything connected, keyed by `${provider}:${host}`.
 *
 * `github` on its own is not a key. Two connections can both be `gitlab` and be
 * different servers, and — the part that is easy to get wrong — both can be
 * `github` too. The hosted providers get their canonical host rather than a
 * special case, because a key whose shape depends on which provider it is, is a
 * key every reader has to stop and think about.
 *
 * **The set lives on the session's JWT, so it lives as long as the session.**
 * Signing out drops every connection and signing back in re-establishes the one
 * you signed in with; a second provider is one click to reconnect. That is the
 * price of Phase 29's decision that a token rides the session
 * rather than a store, and the pressure point that would reopen it is somebody
 * reconnecting often enough to notice — not caution now.
 *
 * **Phase 32 makes that pressure lower rather than higher**, which is worth
 * noting where the cost is stated: with a working tree in the browser, a
 * connection is needed to PUSH and for nothing else. Editing, committing,
 * branching and reverting all happen with no credential at all, so a connection
 * that expired between sessions is met at the moment somebody chose to publish
 * rather than in the middle of their work.
 */
export const GitProviderConnections = z.record(z.string(), GitProviderConnection);
export type GitProviderConnections = z.infer<typeof GitProviderConnections>;

/**
 * Case and whitespace folded, so one server is one key.
 *
 * `GitProviderHost` already does this — at a PARSE boundary, which is where a host
 * arrives from a query string. What it cannot reach is a connection built in
 * code, and that gap is real rather than theoretical: `withConnection` takes a
 * typed object, so nothing parses, and `GitHub.com` beside `github.com` would
 * be two connections to one server with no error anywhere.
 *
 * The two layers do different jobs and both are needed. The schema REFUSES a
 * host that is really a URL; this CANONICALISES one that is merely typed
 * differently.
 */
const normaliseHost = (host: string): string => host.trim().toLowerCase();

export const buildConnectionKey = (gitProvider: GitProvider, host: string): string =>
  `${gitProvider}:${normaliseHost(host)}`;

/**
 * How long before expiry a token is due for a refresh.
 *
 * A token that expires during the request it was fetched for is a token that
 * expired, so the window has to cover the slowest thing done with one. A minute
 * is well past a provider round trip and well short of the eight hours a GitHub
 * user-to-server token lives.
 */
export const REFRESH_WINDOW_MS = 60_000;

/**
 * Written as three refusals rather than one expression, and the middle one is
 * the reason: without it the arithmetic still gives the right answer, because
 * `undefined - 60000` is `NaN` and `NaN <= nowMs` is false. That is correct by
 * accident, unobservable to any test, and exactly the kind of thing that stops
 * being true when somebody rearranges the comparison.
 */
export const isRefreshDue = (credential: GitProviderCredential, nowMs: number): boolean => {
  if (credential.kind !== "active") return false;
  if (credential.expiresAtMs === undefined) return false;
  return credential.expiresAtMs - REFRESH_WINDOW_MS <= nowMs;
};

/**
 * A token with no expiry is never due for a refresh, which is not an oversight: a GitHub
 * OAuth App token has no lifetime at all, and an App that has not turned on
 * expiring user tokens issues the same. Treating absent-expiry as
 * expire-immediately would refresh on every request with nothing to refresh
 * from.
 */
export const shouldRefresh = (
  credential: GitProviderCredential | undefined,
  nowMs: number,
): credential is Extract<GitProviderCredential, { kind: "active" }> =>
  credential !== undefined && credential.kind === "active" && isRefreshDue(credential, nowMs);

/**
 * True when the access token has run out and the refresh token is still held.
 *
 * The session refreshes a due credential on each request, and a refresh that
 * reaches the Git provider either refreshes it or expires it. So a credential in
 * this state is one whose refresh could not reach the token endpoint, and a
 * refusal of its access token says nothing about the connection.
 */
export const isAwaitingRefresh = (credential: GitProviderCredential, nowMs: number): boolean =>
  credential.kind === "active" &&
  credential.refreshToken !== undefined &&
  credential.expiresAtMs !== undefined &&
  credential.expiresAtMs <= nowMs;

/** What a provider hands back from the token endpoint. */
export const TokenResponse = z.object({
  access_token: z.string(),
  /** Seconds, which is what OAuth 2 says and what GitHub sends. */
  expires_in: z.number().optional(),
  refresh_token: z.string().optional(),
});
export type TokenResponse = z.infer<typeof TokenResponse>;

/**
 * The credential a refresh produced.
 *
 * The old refresh token is kept when the response omits one, because a rotating
 * provider sends a new one and a non-rotating provider sends none — and dropping it
 * on the second would turn a working credential into one that can never be
 * refreshed again.
 */
export const buildRefreshedCredential = (
  previous: Extract<GitProviderCredential, { kind: "active" }>,
  response: TokenResponse,
  nowMs: number,
): GitProviderCredential => ({
  kind: "active",
  accessToken: response.access_token,
  ...(response.expires_in === undefined ? {} : { expiresAtMs: nowMs + response.expires_in * 1000 }),
  ...((response.refresh_token ?? previous.refreshToken)
    ? { refreshToken: response.refresh_token ?? previous.refreshToken }
    : {}),
});

/** What Auth.js hands the `jwt` callback on the sign-in call, as far as this cares. */
export const SignedInAccount = z.object({
  access_token: z.string().optional(),
  expires_at: z.number().optional(),
  refresh_token: z.string().optional(),
});
export type SignedInAccount = z.infer<typeof SignedInAccount>;

/**
 * The credential a sign-in established, or nothing when the provider issued no
 * token. Nothing in the app does today, since GitHub is the only way in since
 * Phase 25 — but a provider that issues no token is a shape Auth.js supports
 * and this refuses to guess about.
 *
 * `expires_at` is SECONDS from Auth.js, matching the OAuth response it came
 * from, and every other number here is milliseconds. Converting at the one
 * boundary where the unit changes is what stops the mistake from being made
 * again at the next reader.
 */
export const toCredential = (account: SignedInAccount): GitProviderCredential | undefined => {
  if (account.access_token === undefined) return undefined;

  return {
    kind: "active",
    accessToken: account.access_token,
    ...(account.expires_at === undefined ? {} : { expiresAtMs: account.expires_at * 1000 }),
    ...(account.refresh_token === undefined ? {} : { refreshToken: account.refresh_token }),
  };
};

/**
 * The connection a sign-in establishes, or nothing when what you signed in with
 * was not a Git provider.
 *
 * **`authProviderId` is Auth.js's word, and it is not this module's.** Auth.js
 * calls GitHub, the OIDC issuer and the developer bypass all "providers", and
 * `GitProvider` here means something narrower: a place repositories live. The
 * two vocabularies overlap on GitHub and nowhere else, so the parameter is
 * named for whose word it is.
 *
 * The overlap is also the mechanism: an Auth.js provider id that parses as a
 * `GitProvider` is one, and `sso` and `dev` do not parse. That keeps the check
 * to one question rather than a list of names to keep in step with the provider
 * list.
 *
 * `identity`, never `repositories`: OAuth authorises, installation grants, and only
 * the first of those happened here. `source: "sign-in"` is what later makes
 * this the one connection that cannot be disconnected.
 */
export const buildSignInConnection = (
  authProviderId: string,
  account: SignedInAccount,
): GitProviderConnection | undefined => {
  const gitProvider = GitProvider.safeParse(authProviderId);
  if (!gitProvider.success) return undefined;

  const credential = toCredential(account);
  if (credential === undefined) return undefined;

  return {
    gitProvider: gitProvider.data,
    host: DEFAULT_GIT_PROVIDER_HOST[gitProvider.data],
    capability: "identity",
    source: "sign-in",
    credential,
  };
};

/**
 * The connections on a token, or none.
 *
 * A shape that does not parse is DROPPED rather than thrown on. What reaches
 * here is a cookie the browser has been carrying since whenever, and the only
 * thing a throw would achieve is a signed-in user who cannot load a page — for
 * a field whose worst case is reconnecting a provider.
 */
export const parseConnections = (value: unknown): GitProviderConnections => {
  const parsed = GitProviderConnections.safeParse(value);
  return parsed.success ? parsed.data : {};
};

/**
 * What may be asked of the set from outside the `jwt` callback.
 *
 * This is the INPUT channel `unstable_update` writes through, and it is parsed
 * on arrival for the ordinary reason: the caller is a route handler or a Server
 * Action, and a client is not a trust boundary.
 */
const ConnectionUpdate = z.object({
  connect: GitProviderConnection.optional(),
  disconnect: z.string().optional(),
});

/**
 * One update folded in, refusals included.
 *
 * **The disconnect rule is enforced here as well as at the action that offers
 * it**, and that is not belt-and-braces for its own sake: the action's check is
 * what produces a message a person can read, and this one is what makes the
 * rule true. A UI that hid the button would still leave the update reachable.
 */
export const applyConnectionUpdate = (
  connections: GitProviderConnections,
  update: unknown,
): GitProviderConnections => {
  const parsed = ConnectionUpdate.safeParse(update);
  if (!parsed.success) return connections;

  const connected = parsed.data.connect
    ? withConnection(connections, parsed.data.connect)
    : connections;

  const connectionKey = parsed.data.disconnect;
  if (connectionKey === undefined) return connected;

  const target = connected[connectionKey];
  if (target === undefined || !canDisconnect(target)) return connected;

  return withoutConnection(connected, connectionKey);
};

/**
 * The set with one connection added or replaced.
 *
 * **A replacement keeps the existing source**, which is what makes reconnecting
 * the provider you signed in with a re-authorisation rather than a demotion. An
 * expired identity connection is reconnected through the ordinary connect flow,
 * and it must not come back as something you can then disconnect out from under
 * your own session.
 */
export const withConnection = (
  connections: GitProviderConnections,
  connection: GitProviderConnection,
): GitProviderConnections => {
  const host = normaliseHost(connection.host);
  const connectionKey = buildConnectionKey(connection.gitProvider, host);
  const source = connections[connectionKey]?.source === "sign-in" ? "sign-in" : connection.source;

  // The stored host is the normalised one too, so what a surface prints and
  // what the key says can never disagree.
  return { ...connections, [connectionKey]: { ...connection, host, source } };
};

/**
 * Whether a connection may be removed.
 *
 * You cannot disconnect the one you signed in with. Doing so would leave a
 * session whose identity provider it can no longer talk to — signed in, and
 * unable to prove to whom. Disconnecting it is signing out, and the surface
 * should say that rather than offering a button that half-works.
 *
 * Downgrading it is a different matter and is allowed: revoking the App's
 * repository access leaves an `identity` connection, which is a coherent state
 * and the one every new user starts in.
 */
export const canDisconnect = (connection: GitProviderConnection): boolean =>
  connection.source !== "sign-in";

/** The set with one connection removed. Removing an absent key is a no-op. */
export const withoutConnection = (
  connections: GitProviderConnections,
  connectionKey: string,
): GitProviderConnections => {
  const { [connectionKey]: _removed, ...rest } = connections;
  return rest;
};

/** The set with one connection's credential replaced, the rest untouched. */
export const withCredential = (
  connections: GitProviderConnections,
  connectionKey: string,
  credential: GitProviderCredential,
): GitProviderConnections => {
  const existing = connections[connectionKey];
  if (existing === undefined) return connections;

  return { ...connections, [connectionKey]: { ...existing, credential } };
};

/** Which connections are due a refresh, so the caller fetches only those. */
export const findRefreshDueKeys = (connections: GitProviderConnections, nowMs: number): string[] =>
  Object.entries(connections)
    .filter(([, connection]) => shouldRefresh(connection.credential, nowMs))
    .map(([connectionKey]) => connectionKey);

/**
 * What a connection looks like with the credential taken out.
 *
 * This is the ONLY shape that may cross to a client. Everything a surface needs
 * to draw — which provider, which host, what it can do, whether it is dead — is
 * here, and the token is not, so the page listing your connections is an
 * ordinary Server Component reading an ordinary session rather than a
 * server-only module with a redaction step somebody has to remember.
 */
export interface PublicConnection {
  connectionKey: string;
  gitProvider: GitProvider;
  host: string;
  capability: GitProviderCapability;
  source: ConnectionSource;
  credentialStatus: GitProviderCredential["kind"];
}

/**
 * The set, redacted and ordered.
 *
 * Sorted with the identity connection first and the rest by key, because a list
 * that reorders itself between renders reads as a bug — and because the one you
 * signed in with is the one the user is looking for.
 */
export const buildPublicConnections = (connections: GitProviderConnections): PublicConnection[] =>
  Object.entries(connections)
    .map(([connectionKey, connection]) => ({
      connectionKey,
      gitProvider: connection.gitProvider,
      host: connection.host,
      capability: connection.capability,
      source: connection.source,
      credentialStatus: connection.credential.kind,
    }))
    .sort((left, right) => {
      if (left.source !== right.source) return left.source === "sign-in" ? -1 : 1;
      return left.connectionKey.localeCompare(right.connectionKey);
    });
