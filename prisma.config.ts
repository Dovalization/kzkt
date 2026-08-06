import "dotenv/config";

import { defineConfig } from "prisma/config";

/**
 * Prisma 7 moved the connection URL out of `schema.prisma` — a datasource block
 * with a `url` is now a validation error, not a deprecation.
 *
 * This file is the CLI's half. The application's half is the driver adapter in
 * `src/shared/infra/prisma.ts`; both read `DATABASE_URL`, and `dotenv/config` is what
 * lets the CLI see a `.env` that Next.js would otherwise load on its own.
 *
 * Deliberately not importing `@/lib/env`: that module is `server-only`, and it
 * validates the app's whole environment. `prisma migrate` needs one variable
 * and should not fail because an unrelated auth secret is missing.
 */
const databaseUrl = process.env["DATABASE_URL"];

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  // Spread rather than assigned: under `exactOptionalPropertyTypes` an absent
  // `DATABASE_URL` is not the same as `url: undefined`, and `prisma generate`
  // works without a database while `prisma migrate` does not.
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});
