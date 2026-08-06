import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

import { getEnv } from "./env";

/**
 * The Prisma client, as a lazily-created singleton.
 *
 * `import "server-only"` is the load-bearing line: it turns "this reached a
 * client component" into a build error rather than a lint warning, which is the
 * stronger of the two gates. The ESLint fence stays as well — one catches the
 * import, the other catches the bundle.
 *
 * Lazy because auth is optional (see `env.ts`). With no `DATABASE_URL` there is
 * no database, and constructing a client at module scope would turn a supported
 * configuration into a crash on import.
 *
 * The global is the standard dev-reload guard: Next's HMR re-evaluates modules
 * on every edit, and a new pool per reload exhausts Postgres connections within
 * a few minutes of normal work.
 */
// `var` rather than `let`: only `var` creates a binding on `globalThis`, which
// is the entire point of the declaration.
declare global {
  var cachedPrismaClient: PrismaClient | undefined;
}

export function getPrisma(): PrismaClient {
  if (globalThis.cachedPrismaClient) return globalThis.cachedPrismaClient;

  const { DATABASE_URL, NODE_ENV } = getEnv();

  if (!DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is not set, so there is no database to talk to. This is a supported configuration — the canvas runs anonymously — which means something reached the database on a path that should have checked `DATABASE_URL` from `getEnv()` first.",
    );
  }

  // Prisma 7 takes the connection through a driver adapter rather than a
  // datasource URL in the schema.
  const client = new PrismaClient({
    adapter: new PrismaPg({ connectionString: DATABASE_URL }),
  });

  if (NODE_ENV !== "production") globalThis.cachedPrismaClient = client;

  return client;
}
