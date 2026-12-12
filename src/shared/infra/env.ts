import { z } from "zod";

/**
 * Environment, parsed once at import and exported as a const.
 *
 * A const rather than a memo: there is exactly one process environment and it
 * does not change under us, so nothing here needs mutable state, and parsing at
 * import is what makes a bad environment a boot failure instead of a failure on
 * whichever request touches it first.
 *
 * **No `server-only` marker**, so a Client Component can ask this which
 * environment it is running in rather than reaching for a bare `process.env` at
 * the point of use. That is safe for the reason below, and it comes with one
 * consequence worth knowing: on the client every variable except `NODE_ENV`
 * reads as `undefined`, because there is nothing else there to read. Guard with
 * one on the server, and the answer is real; guard with one in a component, and
 * the answer is always "unset".
 *
 * **The auth/database fields stay `.optional()` here even though an account is
 * now required (invariant 12, reversed 2026-08-07, Phase 9).**
 * That is a client-bundling constraint, not a product statement: this module is
 * imported from Client Components (`design-provider.tsx` reads `NODE_ENV` off
 * it), and in the browser these four always read as `undefined` regardless of
 * what is actually configured. Making them non-optional here would make
 * `parseEnv()` throw on every page load, in every browser, unconditionally —
 * not what "fail fast" is supposed to mean. The real requirement is enforced in
 * `auth.config.ts`, which is edge/Node-only and is what both `proxy.ts` and
 * `auth.ts` import — so it throws on every request and every server action,
 * without this module ever needing a server/client split.
 *
 * Note for deploys: because `auth.config.ts` throws, a Vercel Preview build
 * fails until the Preview environment has the same variables as Production.
 * It reads as a broken build rather than a missing secret.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /**
   * Arms the local-development sign-in, which is an authentication bypass.
   *
   * Deliberately a second condition rather than trusting `NODE_ENV` alone:
   * that variable is one a preview deploy or a container default can get
   * wrong, and this one nobody sets by accident. `dev-sign-in.ts` has the rest.
   */
  DEV_SIGN_IN: z.literal("1").optional(),
  /**
   * Single sign-on, as generic OIDC rather than a named vendor.
   *
   * All-or-nothing: with the first three unset there is no provider, no button
   * and nothing for an individual to read past — which is how this stays
   * invisible on a deployment that is one person. `shared/infra/sso.ts` has
   * the rest, including why entitlement is read here and never decided here.
   */
  SSO_ISSUER: z.string().url("must be the issuer URL").optional(),
  SSO_CLIENT_ID: z.string().min(1).optional(),
  SSO_CLIENT_SECRET: z.string().min(1).optional(),
  /** What the button says. Deployments call their own SSO their own name. */
  SSO_NAME: z.string().min(1).optional(),
  /** Narrows an IdP application that fronts more than one audience. */
  SSO_REQUIRED_GROUP: z.string().min(1).optional(),
  // Long enough that a placeholder like "changeme" cannot pass. Auth.js signs
  // session JWTs with this, so a weak value is a forgeable session.
  AUTH_SECRET: z.string().min(32, "must be at least 32 characters").optional(),
  /**
   * The deployment's stable public origin.
   *
   * Auth.js reads this variable itself, to build an OAuth callback that matches
   * the one registered on the app rather than whatever host the request arrived
   * on. `metadataBase` needs the same fact for the same reason — Vercel mints a
   * hostname per deployment, so a link preview built from the request's host
   * would point its image at a URL that goes stale on the next push. One
   * variable, because it is one fact: where this deployment actually lives.
   */
  AUTH_URL: z.string().url("must be the app's origin").optional(),
  AUTH_GITHUB_ID: z.string().min(1).optional(),
  AUTH_GITHUB_SECRET: z.string().min(1).optional(),
  /**
   * A second Git provider, and its absence is the ordinary case.
   *
   * Unlike the GitHub pair these are never required: a deployment that has not
   * registered a GitLab application simply offers no GitLab button.
   * `git-provider/config.ts` reads them as a pair, so half of one is the same as
   * neither.
   */
  AUTH_GITLAB_ID: z.string().min(1).optional(),
  AUTH_GITLAB_SECRET: z.string().min(1).optional(),
  /**
   * The GitHub App's slug — the last segment of its public URL, never its
   * client id.
   *
   * Without it there is no install step offered, which is the honest behaviour
   * on a deployment that registered an OAuth App instead: there is nothing to
   * install. `git-provider/install.ts` has the rest.
   */
  AUTH_GITHUB_APP_SLUG: z.string().min(1).optional(),
  /**
   * Derives the key that encrypts each account's "My local designs" (ADR-047). Its own secret,
   * so a rotation of `AUTH_SECRET` after a leak cannot make those designs unreadable.
   */
  WORKSPACE_KEY_SECRET: z.string().min(32, "must be at least 32 characters").optional(),
  /** The commit of a Vercel deployment. Unset in local development, which shows no version. */
  VERCEL_GIT_COMMIT_SHA: z.string().min(1).optional(),
});

export type Env = z.infer<typeof schema>;

/**
 * Each variable named as a MEMBER, never `safeParse(process.env)`.
 *
 * That is what makes this module importable from a component at all. A bundler
 * rewrites `process.env.NODE_ENV` to a literal in the client bundle and leaves
 * `process.env` itself empty there, so parsing the bare object would read every
 * browser as development — including production, where these stores would then
 * be hung off `window` for every visitor.
 *
 * It is also what keeps the secrets out. Only the names written here can be
 * substituted, a bundler substitutes nothing but `NODE_ENV` and `NEXT_PUBLIC_*`
 * on the client, and the rest therefore arrive as `undefined` there — which is
 * exactly why they stay optional in this schema rather than enforced here.
 */
const parseEnv = (): Env => {
  const variables = {
    NODE_ENV: process.env.NODE_ENV,
    AUTH_SECRET: process.env.AUTH_SECRET,
    AUTH_URL: process.env.AUTH_URL,
    AUTH_GITHUB_ID: process.env.AUTH_GITHUB_ID,
    AUTH_GITHUB_SECRET: process.env.AUTH_GITHUB_SECRET,
    AUTH_GITLAB_ID: process.env.AUTH_GITLAB_ID,
    AUTH_GITLAB_SECRET: process.env.AUTH_GITLAB_SECRET,
    AUTH_GITHUB_APP_SLUG: process.env.AUTH_GITHUB_APP_SLUG,
    WORKSPACE_KEY_SECRET: process.env.WORKSPACE_KEY_SECRET,
    VERCEL_GIT_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA,
    DEV_SIGN_IN: process.env.DEV_SIGN_IN,
    SSO_ISSUER: process.env.SSO_ISSUER,
    SSO_CLIENT_ID: process.env.SSO_CLIENT_ID,
    SSO_CLIENT_SECRET: process.env.SSO_CLIENT_SECRET,
    SSO_NAME: process.env.SSO_NAME,
    SSO_REQUIRED_GROUP: process.env.SSO_REQUIRED_GROUP,
  };

  // A copy of `.env.example` has `KEY=` lines, which read as empty strings.
  // An empty value is an unset one.
  const setVariables = Object.fromEntries(
    Object.entries(variables).map(([name, value]) => [name, value === "" ? undefined : value]),
  );
  const result = schema.safeParse(setVariables);

  if (!result.success) {
    const messages = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment:\n${messages}`);
  }

  return result.data;
};

/**
 * The environment itself, not an accessor for it.
 *
 * There was a `getEnv()` in front of this and it bought nothing: the parse
 * already happens once at import, so the function was never lazy, never
 * memoised anything, and had no seam anybody used. What it did buy was
 * fourteen call sites writing `getEnv().NODE_ENV` where `env.NODE_ENV` says
 * the same thing.
 */
export const env = parseEnv();
