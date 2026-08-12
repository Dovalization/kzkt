import "server-only";

import Redis from "ioredis";

import { getEnv } from "./env";

/**
 * The Redis connection, as a lazily-created singleton — `prisma.ts`'s shape,
 * for the same three reasons.
 *
 * `import "server-only"` turns "this reached a client component" into a build
 * error rather than a lint warning. Lazy, because `REDIS_URL` is optional and
 * with it unset the app is single-player rather than broken (invariant 6). And
 * the global guard is what stops Next's HMR opening a new connection on every
 * edit until the server runs out.
 *
 * **`ioredis` over TCP rather than Upstash's REST client.** Fluid Compute is
 * Node, not edge, so a real subscriber is available — and pub/sub is the whole
 * point here (`docs/MILESTONE-17.md`). Upstash speaks RESP as well as REST, so
 * one client library covers local Docker and production.
 */
declare global {
  // `var` rather than `let`: only `var` creates a binding on `globalThis`,
  // which is the entire point of the declaration.
  var cachedRedisClient: Redis | undefined;
}

/** True when a room can be opened at all. Callers branch on this, not on a throw. */
export function isRealtimeConfigured(): boolean {
  return getEnv().REDIS_URL !== undefined;
}

const connect = (url: string): Redis =>
  new Redis(url, {
    // A socket handler cannot wait out a long backoff, and a queued command
    // that resolves minutes later is worse than one that fails now: the caller
    // has already told somebody their cursor moved.
    maxRetriesPerRequest: 2,
    // Serverless: connections are created per instance and the instance may be
    // frozen between requests. Failing fast beats holding a dead socket.
    connectTimeout: 5_000,
    lazyConnect: false,
  });

export function getRedis(): Redis {
  if (globalThis.cachedRedisClient) return globalThis.cachedRedisClient;

  const { REDIS_URL, NODE_ENV } = getEnv();
  if (!REDIS_URL) {
    throw new Error(
      "REDIS_URL is not set, so there is no room to join. This is a supported configuration — the board is single-player without it — which means something reached Redis on a path that should have checked `isRealtimeConfigured()` first.",
    );
  }

  const client = connect(REDIS_URL);
  if (NODE_ENV !== "production") globalThis.cachedRedisClient = client;
  return client;
}

/**
 * A second connection, for one subscription.
 *
 * Redis puts a subscribed connection into a mode where it accepts almost
 * nothing else, so a subscriber cannot be the client that also runs `INCR` and
 * `PUBLISH`. Not pooled and not cached: each socket owns one and closes it on
 * disconnect, which is also what stops a leaked subscriber outliving the person
 * it was listening for.
 */
export function createSubscriber(): Redis {
  const { REDIS_URL } = getEnv();
  if (!REDIS_URL) throw new Error("REDIS_URL is not set, so there is nothing to subscribe to.");
  return connect(REDIS_URL);
}
