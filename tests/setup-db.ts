import { config as loadEnvFile } from "dotenv";

/**
 * Points `getPrisma()` at `.env.test`'s `DATABASE_URL` instead of `.env`'s,
 * before any file in the `db` project imports it.
 *
 * `env.ts` parses `process.env` once at import and memoizes the result, so
 * this has to run — and overwrite `process.env.DATABASE_URL` — before
 * `env.ts` is ever imported in this worker. `vitest.config.ts`'s `db`
 * project loads this as a `setupFiles` entry for exactly that ordering
 * guarantee; reading `getEnv()` here instead would memoize `.env`'s
 * `DATABASE_URL` first and defeat the override entirely.
 *
 * Same key, different file, rather than a second key in `.env` — Next.js
 * already treats `.env.test` as the convention for "this NODE_ENV gets its
 * own values," and `getPrisma()` doesn't need to know a second name exists.
 *
 * The check below is the actual fix, not the override itself: every file in
 * `tests/db/` truncates `users`/`design` in its own `beforeEach`, against
 * whatever `getPrisma()` resolves to. Once, that was the same database this
 * project's own dev server was signed into, because both read `.env`'s
 * `DATABASE_URL` and nothing distinguished them. Failing loudly when
 * `.env.test` is missing, or resolves to the same URL `.env` already gave
 * this process, turns "silently deletes real local data" into "won't run
 * until you configure a disposable database," which is the only acceptable
 * failure mode for a suite whose whole job is truncating tables.
 */
const liveDatabaseUrl = process.env.DATABASE_URL;

const result = loadEnvFile({ path: ".env.test", override: true });
if (result.error) {
  throw new Error(
    "Couldn't load .env.test. tests/db/**/*.db.test.ts truncate `users`/`design` on every run — pointing them at .env's real DATABASE_URL wipes local data. Create .env.test with a DATABASE_URL for a SEPARATE database on the same Postgres instance (see .env.test.example).",
  );
}

const testDatabaseUrl = process.env.DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error(".env.test exists but declares no DATABASE_URL. See .env.test.example.");
}

if (testDatabaseUrl === liveDatabaseUrl) {
  throw new Error(
    ".env.test's DATABASE_URL is identical to .env's. tests/db/**/*.db.test.ts truncate `users`/`design` on every run, which would wipe the same database your dev server uses. Point .env.test at a separate database.",
  );
}

/**
 * A different database *name* on the same `prisma dev` server is not enough
 * — verified directly on 2026-08-10 that this local server does not actually
 * isolate databases by name: a row written through one database name was
 * immediately visible through another on the same port. The string check
 * above would have passed anyway, since the two URLs differ in the path
 * segment. Same port is what actually means "same underlying storage" on
 * this tool, so that's the check that catches it. See .env.test.example for
 * how to run .env.test's Postgres as a separate `prisma dev` server.
 */
if (
  liveDatabaseUrl !== undefined &&
  new URL(testDatabaseUrl).port === new URL(liveDatabaseUrl).port
) {
  throw new Error(
    ".env.test's DATABASE_URL uses the same port as .env's. On this project's local prisma dev server, different database names on the same port do not actually isolate storage, so tests/db/**/*.db.test.ts's truncation would still reach .env's database. Run .env.test's Postgres as a separate `prisma dev --name <name> --port <port>` server — see .env.test.example.",
  );
}
