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
 * now required (invariant 12, reversed 2026-08-07, `docs/MILESTONE-9.md`).**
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
 * axm hit exactly that, and it reads as a broken build rather than a missing
 * secret.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Long enough that a placeholder like "changeme" cannot pass. Auth.js signs
  // session JWTs with this, so a weak value is a forgeable session.
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters").optional(),
  AUTH_GITHUB_ID: z.string().min(1).optional(),
  AUTH_GITHUB_SECRET: z.string().min(1).optional(),
  DATABASE_URL: z.string().url("DATABASE_URL must be a connection URL").optional(),
  // Room state for the realtime phase — presence, cursors, locks, and the
  // replay buffer. Optional on the same client-bundling grounds as the four
  // above, and genuinely optional besides: with it unset the realtime route
  // refuses to open a socket and the board is single-player, which invariant 6
  // requires anyway. Nothing durable lives here (invariant 12).
  REDIS_URL: z.string().url("REDIS_URL must be a connection URL").optional(),
  /**
   * Where the browser opens its room socket, when that is not this app.
   *
   * `NEXT_PUBLIC_` because it is read in the browser, and one of only two names
   * a bundler will substitute there. Set in local dev, where the upgrade cannot
   * happen inside Next and `pnpm dev:realtime` serves rooms on its own port.
   * Absent in production, where the client derives `wss://<this host>/api/rooms`
   * — which is the point of the route being part of the same app.
   */
  NEXT_PUBLIC_REALTIME_PORT: z.string().regex(/^\d+$/).optional(),
  // Both optional, and deliberately not validated as a pair: `email.ts` logs
  // an invite to the console instead of sending when either is absent, so
  // local dev never needs a real Resend key.
  RESEND_API_KEY: z.string().optional(),
  // Accepts the bare-address or "Display Name <email>" form Resend uses as
  // the From header.
  RESEND_EMAIL_FROM: z.string().min(1).optional(),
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
  const result = schema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    AUTH_SECRET: process.env.AUTH_SECRET,
    AUTH_GITHUB_ID: process.env.AUTH_GITHUB_ID,
    AUTH_GITHUB_SECRET: process.env.AUTH_GITHUB_SECRET,
    DATABASE_URL: process.env.DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
    NEXT_PUBLIC_REALTIME_PORT: process.env.NEXT_PUBLIC_REALTIME_PORT,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    RESEND_EMAIL_FROM: process.env.RESEND_EMAIL_FROM,
  });

  if (!result.success) {
    const messages = result.error.issues.map((issue) => `  - ${issue.message}`).join("\n");
    throw new Error(`Invalid environment:\n${messages}`);
  }

  return result.data;
};

/**
 * The environment itself, not an accessor for it.
 *
 * There was a `getEnv()` in front of this and it bought nothing: the parse
 * already happens once at import, so the function was never lazy, never
 * memoised anything, and had no seam anybody used — no test mocks it, and
 * `tests/setup-db.ts` deliberately reads `process.env` directly rather than
 * going through here at all. What it did buy was fourteen call sites writing
 * `getEnv().NODE_ENV` where `env.NODE_ENV` says the same thing.
 */
export const env = parseEnv();
