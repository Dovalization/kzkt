import "server-only";

import { z } from "zod";

/**
 * Environment, parsed once at import and read through `getEnv()`.
 *
 * A const behind an accessor rather than a memo: there is exactly one process
 * environment and it does not change under us, so nothing here needs mutable
 * state, and parsing at import is what makes a bad environment a boot failure
 * instead of a failure on whichever request touches it first.
 *
 * **No `server-only` marker**, so a Client Component can ask this which
 * environment it is running in rather than reaching for a bare `process.env` at
 * the point of use. That is safe for the reason below, and it comes with one
 * consequence worth knowing: on the client every variable except `NODE_ENV`
 * reads as `undefined`, because there is nothing else there to read. Guard with
 * one on the server, and the answer is real; guard with one in a component, and
 * the answer is always "unset".
 *
 * **Auth is optional on purpose.** Invariant 12 says the canvas works fully
 * offline and signed out, and that has to be true of a fresh clone too — if
 * this module threw on a missing `AUTH_GITHUB_ID`, nobody could run `pnpm dev`
 * without first registering an OAuth app, and the account would have stopped
 * being an enhancement and become a gate. Signing in is a way to save to the
 * cloud, not a way to get in.
 *
 * What *is* an error is configuring auth halfway. Three of four variables set
 * means someone intended auth and mistyped, and the failure that produces —
 * a sign-in button that 500s on callback — is much worse than a clear throw
 * at boot. So the rule is all-or-nothing rather than all-or-error.
 *
 * Note for deploys: because this throws, a Vercel Preview build fails until the
 * Preview environment has the same variables as Production. axm hit exactly
 * that, and it reads as a broken build rather than a missing secret.
 */
/**
 * `DATABASE_URL` is deliberately not in this group.
 *
 * Grouping it with the rest made a normal workflow impossible: setting up the
 * database first — `prisma dev`, then `prisma migrate` — needs `DATABASE_URL`
 * and nothing else, and the all-or-nothing rule rejected exactly that, demanding
 * OAuth credentials before a single migration could run. Found by hitting it.
 *
 * The dependency only runs one way: auth needs a database, because the adapter
 * writes users into one. A database without auth is just a database.
 */
const OAUTH_KEYS = ["AUTH_SECRET", "AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET"] as const;

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    // Long enough that a placeholder like "changeme" cannot pass. Auth.js signs
    // session JWTs with this, so a weak value is a forgeable session.
    AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters").optional(),
    AUTH_GITHUB_ID: z.string().min(1).optional(),
    AUTH_GITHUB_SECRET: z.string().min(1).optional(),
    DATABASE_URL: z.string().url("DATABASE_URL must be a connection URL").optional(),
  })
  .superRefine((value, context) => {
    const missing = OAUTH_KEYS.filter((key) => value[key] === undefined);

    if (missing.length > 0 && missing.length < OAUTH_KEYS.length) {
      context.addIssue({
        code: "custom",
        message: `Auth is half-configured. Set all of these or none of them — missing: ${missing.join(", ")}. Leaving all three unset is supported: the canvas runs anonymously and the sign-in button is hidden.`,
      });
      return;
    }

    if (missing.length === 0 && value.DATABASE_URL === undefined) {
      context.addIssue({
        code: "custom",
        message:
          "OAuth is configured but DATABASE_URL is not. The adapter writes users to a database, so sign-in would fail at the callback — after the user has already approved on GitHub, which is the worst place to discover it.",
      });
    }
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
 * on the client, and the rest therefore arrive as `undefined` rather than as
 * values. The all-or-nothing rule above sees three absent OAuth keys and calls
 * that the supported anonymous configuration, so nothing throws either.
 */
const parseEnv = (): Env => {
  const result = schema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    AUTH_SECRET: process.env.AUTH_SECRET,
    AUTH_GITHUB_ID: process.env.AUTH_GITHUB_ID,
    AUTH_GITHUB_SECRET: process.env.AUTH_GITHUB_SECRET,
    DATABASE_URL: process.env.DATABASE_URL,
  });

  if (!result.success) {
    const messages = result.error.issues.map((issue) => `  - ${issue.message}`).join("\n");
    throw new Error(`Invalid environment:\n${messages}`);
  }

  return result.data;
};

const env = parseEnv();

/**
 * There is no `isAuthConfigured` flag here, and that is the point of the rule
 * above: once this has parsed, the four variables move together, so a caller
 * checks the one it actually needs — `AUTH_GITHUB_ID` to offer the provider,
 * `DATABASE_URL` to reach the database, `AUTH_SECRET` to read a session — and
 * gets the same answer a flag would have given. A boolean would have been a
 * fifth thing to keep in step with four values that already cannot disagree.
 */
export function getEnv(): Env {
  return env;
}
