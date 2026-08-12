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
// Captured before the override too, for the identical Redis check further down.
const liveRedisUrl = process.env.REDIS_URL;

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
 * ~~Same port means same storage.~~ **Same database NAME does.**
 *
 * This used to compare ports, because the local server was `prisma dev` and
 * that one does not isolate databases by name — verified directly on
 * 2026-08-10, a row written through one name was immediately readable through
 * another on the same port. The only thing that meant "separate storage"
 * there was a separate server process.
 *
 * The local server is a real Postgres in Docker now (`compose.yaml`), where a
 * database IS the isolation boundary — also verified directly rather than
 * assumed, on 2026-08-12: a table created in `kzkt_dev` does not exist in
 * `kzkt_test`. So the port check has to go, or it would reject the correct
 * setup and push everyone back to running two servers for no reason.
 *
 * What replaces it is the check the port one was standing in for: the two
 * URLs must name different databases. Stricter than the string comparison
 * above, which two URLs differing only in a query parameter would pass.
 */
const databaseNameOf = (url: string): string => new URL(url).pathname.replace(/^\//, "");

if (
  liveDatabaseUrl !== undefined &&
  databaseNameOf(testDatabaseUrl) === databaseNameOf(liveDatabaseUrl)
) {
  throw new Error(
    ".env.test's DATABASE_URL names the same database as .env's. tests/db/**/*.db.test.ts truncate `users`/`design` on every run, which would wipe the database your dev server uses. Point .env.test at a separate database — `pnpm dev:up` creates `kzkt_test` for exactly this. See .env.test.example.",
  );
}

/**
 * The same rule for Redis, added the moment `room.db.test.ts` existed.
 *
 * That suite calls `FLUSHDB` in `beforeEach` — the identical shape of hazard,
 * one line of config away from wiping whatever the dev server is holding. Redis
 * numbers its databases rather than naming them, so the check compares the
 * path; `redis://host:6379` and `redis://host:6379/0` are the same database
 * spelled two ways, which is why an empty path normalises to `0`.
 *
 * Written as a guard rather than trusted to a comment because that is exactly
 * what the Postgres one above did not do, once, and it cost real local data.
 */
const redisDatabaseOf = (url: string): string => new URL(url).pathname.replace(/^\//, "") || "0";

const testRedisUrl = process.env.REDIS_URL;

if (
  liveRedisUrl !== undefined &&
  (testRedisUrl === undefined || redisDatabaseOf(liveRedisUrl) === redisDatabaseOf(testRedisUrl))
) {
  throw new Error(
    ".env.test's REDIS_URL selects the same Redis database as .env's, or does not declare one at all. tests/db/room.db.test.ts calls FLUSHDB on every test, which would wipe whatever room state your dev server is holding. Use a different database number — `redis://localhost:6379/1` is what .env.test.example uses.",
  );
}
