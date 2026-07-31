import "server-only";

import { z } from "zod";

/**
 * Environment, parsed once at import.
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

const result = schema.safeParse(process.env);

if (!result.success) {
  const messages = result.error.issues.map((issue) => `  - ${issue.message}`).join("\n");
  throw new Error(`Invalid environment:\n${messages}`);
}

export const env = result.data;

/**
 * The single place the rest of the app asks whether cloud save exists. Derived
 * rather than stored, so it cannot drift from what is actually configured.
 */
export const isAuthConfigured =
  env.DATABASE_URL !== undefined && OAUTH_KEYS.every((key) => env[key] !== undefined);
