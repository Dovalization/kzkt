import "server-only";

import { channelFor, Participant, PersistedEntry, type ServerMessage } from "@/realtime/message";
import { createSubscriber, getRedis } from "@/shared/infra/redis";

import type Redis from "ioredis";

/**
 * A design's room, as Redis keys (`docs/MILESTONE-17.md`).
 *
 * A Durable Object would have been a room — one object holding a membership
 * list, a counter and a lock table, correct because it is single-threaded.
 * Choosing Vercel plus Redis means rebuilding each of those out of parts, and
 * this file is those parts. That is the real cost of the transport decision.
 *
 * **Nothing here is durable.** Presence, cursors and locks die with the room and
 * are meant to; the design and its history are Postgres's (invariant 12). The
 * one thing that looks like data is the replay buffer, and it is a cache of rows
 * Postgres already has.
 *
 * **Every timeout is a TTL rather than a cleanup on close**, because there is no
 * `onClose` guarantee — if an instance dies, no close event fires. A stale
 * participant ages out of a sorted set; a stale lock expires. The design absorbs
 * the missing event rather than trying to not miss it.
 */

/** How long a lock survives without a refresh. Two refresh intervals plus slack. */
const LOCK_TTL_MS = 15_000;

/**
 * How long a participant survives without a heartbeat. Generous relative to the
 * cursor rate: a person who is present but not moving publishes nothing, so this
 * has to outlast thinking, not just latency.
 */
const PRESENCE_TTL_MS = 30_000;

/**
 * How many recent commands a reconnecting client can catch up through.
 *
 * Provisional. The scoping wanted this chosen against measured `maxDuration`
 * behaviour, on the assumption that reconnects are routine — and the gate found
 * `maxDuration` goes to 1800s, which makes them rare. 200 is roughly an hour of
 * steady editing; the fallback below it is a full reload, which has to work
 * regardless and is the thing worth testing rather than this number.
 */
const REPLAY_LENGTH = 200;

const keys = {
  /** ZSET: connectionId → last heartbeat, ms. Score is what makes staleness readable. */
  presence: (designId: string) => `room:{${designId}}:presence`,
  /** HASH: connectionId → Participant JSON. Read alongside the ZSET above. */
  participants: (designId: string) => `room:{${designId}}:participants`,
  /**
   * LIST of COMMITTED commands, newest first, capped at REPLAY_LENGTH.
   *
   * Persisted rather than relayed, since step 2.5: an entry here has a
   * `logPosition`, which means Postgres has it, which is what makes this a
   * cache of rows rather than the only copy of something.
   */
  replay: (designId: string) => `room:{${designId}}:replay`,
  /** HASH: entityId → `connectionId:expiresAtMs`. See the lock section below. */
  locks: (designId: string) => `room:{${designId}}:locks`,
};

/**
 * `{designId}` is braced in every key above so Redis Cluster hashes them to one
 * slot. Upstash is not a cluster today, but a multi-key operation across slots
 * is the kind of thing that works locally and fails only in production — and
 * the braces cost nothing to write now.
 */

/**
 * Announce a connection and take the current roster.
 *
 * One pipeline rather than four round trips — latency as much as price, since
 * Upstash bills per command.
 */
export async function join(designId: string, participant: Participant): Promise<void> {
  const now = Date.now();
  await getRedis()
    .pipeline()
    .zadd(keys.presence(designId), now, participant.connectionId)
    .hset(keys.participants(designId), participant.connectionId, JSON.stringify(participant))
    // Nothing is durable here, so everything expires. A room nobody has been in
    // for an hour should not still be occupying memory.
    .pexpire(keys.presence(designId), PRESENCE_TTL_MS * 10)
    .pexpire(keys.participants(designId), PRESENCE_TTL_MS * 10)
    .exec();
}

/**
 * Keep this connection in the roster, and keep the roster itself alive.
 *
 * **A heartbeat re-asserts the whole record**, rather than only touching the
 * score. This was one `ZADD`, which was wrong in a way that took two live
 * sessions to see: `join` puts a TTL on both keys and `heartbeat` refreshed
 * neither, so five minutes after the last join both expired — and the next
 * `ZADD` recreated the presence set while the participants hash stayed gone.
 * `roster` then read two live connection ids, `HMGET` returned two nulls, and
 * both were dropped. Everyone vanished from everyone's screen while still
 * connected and still heartbeating every ten seconds.
 *
 * Four commands rather than one, which is the cost of having no room process
 * holding the membership list in memory. Cheap against the 5Hz cursor stream,
 * and it buys a room that repairs itself rather than one that merely avoids
 * breaking.
 */
export async function heartbeat(designId: string, participant: Participant): Promise<void> {
  await getRedis()
    .pipeline()
    .zadd(keys.presence(designId), Date.now(), participant.connectionId)
    // Re-asserted, not just kept alive. Refreshing a TTL cannot bring back a key
    // that already went, so a heartbeat that only pushed the expiry out would
    // prevent the state and never recover from it — and an empty roster nobody
    // can rejoin their way out of is the worst version of this.
    .hset(keys.participants(designId), participant.connectionId, JSON.stringify(participant))
    .pexpire(keys.presence(designId), PRESENCE_TTL_MS * 10)
    .pexpire(keys.participants(designId), PRESENCE_TTL_MS * 10)
    .exec();
}

export async function leave(designId: string, connectionId: string): Promise<void> {
  await getRedis()
    .pipeline()
    .zrem(keys.presence(designId), connectionId)
    .hdel(keys.participants(designId), connectionId)
    .exec();
}

/**
 * Who is in the room, pruning whoever stopped saying so.
 *
 * Pruned on read rather than by a sweeper: there is no process to run one, and
 * the only moment anybody cares whether a participant is stale is the moment
 * somebody asks for the roster.
 */
export async function roster(designId: string): Promise<Participant[]> {
  const redis = getRedis();
  const cutoff = Date.now() - PRESENCE_TTL_MS;

  const stale = await redis.zrangebyscore(keys.presence(designId), "-inf", cutoff);
  if (stale.length > 0) {
    await redis
      .pipeline()
      .zremrangebyscore(keys.presence(designId), "-inf", cutoff)
      .hdel(keys.participants(designId), ...stale)
      .exec();
  }

  const live = await redis.zrange(keys.presence(designId), "0", "-1");
  if (live.length === 0) return [];

  const raw = await redis.hmget(keys.participants(designId), ...live);
  return raw.flatMap((entry) => {
    if (entry === null) return [];
    const parsed = Participant.safeParse(JSON.parse(entry) as unknown);
    return parsed.success ? [parsed.data] : [];
  });
}

export async function publish(designId: string, message: ServerMessage): Promise<void> {
  await getRedis().publish(channelFor(designId), JSON.stringify(message));
}

/**
 * Remember a batch of persisted commands, and tell the room — as one pipeline.
 *
 * Four operations rather than one `PUBLISH` because a reconnecting client needs
 * to catch up on what it missed, and the only place that can come from is a
 * buffer written when something becomes durable.
 *
 * **Only persisted entries are buffered**, which is the shape step 2.5 settled.
 * A live relay is pub/sub and nothing else: it has no position to resume from,
 * and an un-persisted edit lost to a disconnect is one whose writer will report
 * it or whose writer never saved it. Either way, replaying it would be
 * inventing a log entry Postgres does not have.
 */
export async function bufferPersisted(
  designId: string,
  message: Extract<ServerMessage, { kind: "persisted" }>,
): Promise<void> {
  const payload = JSON.stringify(message);
  const pipeline = getRedis().pipeline();

  // One list element per ENTRY, not per message, so `replaySince` can answer a
  // gap that starts in the middle of somebody's batch.
  for (const entry of message.entries) {
    pipeline.lpush(keys.replay(designId), JSON.stringify(entry));
  }

  await pipeline
    .ltrim(keys.replay(designId), 0, REPLAY_LENGTH - 1)
    .pexpire(keys.replay(designId), PRESENCE_TTL_MS * 10)
    .publish(channelFor(designId), payload)
    .exec();
}

/**
 * Everything after `sinceLogPosition`, oldest first — or `null` when the buffer
 * no longer reaches back that far.
 *
 * `null` is the fallback the scoping insisted has to exist and be tested: the
 * client reloads the design in full. It is not an error, it is the honest answer
 * to "I cannot tell you what you missed."
 */
export async function replaySince(
  designId: string,
  sinceLogPosition: number,
): Promise<PersistedEntry[] | null> {
  const raw = await getRedis().lrange(keys.replay(designId), 0, -1);
  if (raw.length === 0) return [];

  const parsed = raw.flatMap((entry) => {
    const value = PersistedEntry.safeParse(JSON.parse(entry) as unknown);
    return value.success ? [value.data] : [];
  });

  // `LPUSH` makes the list newest-first, so the last element is the oldest the
  // buffer still holds. If the client is behind that, the gap is unservable.
  const oldest = parsed[parsed.length - 1]?.logPosition;
  if (oldest !== undefined && oldest > sinceLogPosition + 1) return null;

  return parsed.filter((each) => each.logPosition > sinceLogPosition).reverse();
}

/*
 * Locks live in ONE hash, `entityId -> connectionId:expiresAtMs`, with expiry
 * carried in the value rather than by a TTL on a key each.
 *
 * The key-per-entity version needed `SCAN ... MATCH` to answer "what is held",
 * and `MATCH` filters AFTER iterating — so the cost was proportional to every
 * key in the database, on every join and every acquire or release, and then
 * broadcast. This is one `HGETALL`.
 *
 * Logical expiry is what a single key forces, and it costs nothing: nobody
 * reads these except through this module, so a lock that has lapsed but is
 * still sitting in the hash is invisible either way. It is the same
 * prune-on-read shape presence already uses, for the same reason — there is no
 * process to sweep.
 *
 * `now` is passed in rather than read from Redis. `TIME` is non-deterministic
 * and scripts that call it cannot be replicated verbatim; the caller's clock is
 * good enough for a fifteen-second lease, and one instance's skew only ever
 * costs a lock a moment of its life.
 */

/** `connectionId:expiresAtMs`, split once so the shape lives in one place. */
const heldBy = (raw: string): { connectionId: string; expiresAt: number } | null => {
  const separator = raw.lastIndexOf(":");
  const expiresAt = Number(raw.slice(separator + 1));
  return separator === -1 || !Number.isFinite(expiresAt)
    ? null
    : { connectionId: raw.slice(0, separator), expiresAt };
};

/**
 * Take it if it is free, expired, or already ours. Returns whoever holds it
 * afterwards, so a denial can say who rather than just no.
 */
const ACQUIRE = `
local raw = redis.call("hget", KEYS[1], ARGV[1])
local now = tonumber(ARGV[3])
if raw then
  local at = string.find(raw, ":[^:]*$")
  local holder = string.sub(raw, 1, at - 1)
  local expiresAt = tonumber(string.sub(raw, at + 1))
  if holder ~= ARGV[2] and expiresAt and expiresAt > now then
    return holder
  end
end
redis.call("hset", KEYS[1], ARGV[1], ARGV[2] .. ":" .. (now + tonumber(ARGV[4])))
redis.call("pexpire", KEYS[1], ARGV[5])
return ARGV[2]
`;

/**
 * Extend or drop, but only if it is still ours.
 *
 * Compare-and-act in Lua because the check and the write have to be one step:
 * between reading the holder and writing, the lease can lapse and somebody else
 * can take it, and the refresh would then extend a lock we no longer hold.
 */
const IF_MINE = (action: string) => `
local raw = redis.call("hget", KEYS[1], ARGV[1])
if not raw then return 0 end
local at = string.find(raw, ":[^:]*$")
if string.sub(raw, 1, at - 1) ~= ARGV[2] then return 0 end
${action}
return 1
`;

const REFRESH_IF_MINE = IF_MINE(`
redis.call("hset", KEYS[1], ARGV[1], ARGV[2] .. ":" .. (tonumber(ARGV[3]) + tonumber(ARGV[4])))
redis.call("pexpire", KEYS[1], ARGV[5])
`);

const RELEASE_IF_MINE = IF_MINE(`redis.call("hdel", KEYS[1], ARGV[1])`);

export async function acquireLock(
  designId: string,
  entityId: string,
  connectionId: string,
): Promise<{ granted: boolean; heldBy: string }> {
  const holder = await getRedis().eval(
    ACQUIRE,
    1,
    keys.locks(designId),
    entityId,
    connectionId,
    Date.now(),
    LOCK_TTL_MS,
    PRESENCE_TTL_MS * 10,
  );

  const held = typeof holder === "string" ? holder : connectionId;
  return { granted: held === connectionId, heldBy: held };
}

export async function refreshLock(
  designId: string,
  entityId: string,
  connectionId: string,
): Promise<boolean> {
  const result = await getRedis().eval(
    REFRESH_IF_MINE,
    1,
    keys.locks(designId),
    entityId,
    connectionId,
    Date.now(),
    LOCK_TTL_MS,
    PRESENCE_TTL_MS * 10,
  );
  return result === 1;
}

export async function releaseLock(
  designId: string,
  entityId: string,
  connectionId: string,
): Promise<void> {
  await getRedis().eval(RELEASE_IF_MINE, 1, keys.locks(designId), entityId, connectionId);
}

/**
 * Every lock still live in this room, dropping the lapsed ones as it reads.
 *
 * Pruned rather than merely filtered, so a room somebody edited once does not
 * carry that entity forever. Same pattern, and same reason, as `roster`.
 */
export async function heldLocks(
  designId: string,
): Promise<{ entityId: string; connectionId: string }[]> {
  const redis = getRedis();
  const all = await redis.hgetall(keys.locks(designId));
  const now = Date.now();

  const live = Object.entries(all).flatMap(([entityId, raw]) => {
    const parsed = heldBy(raw);
    return parsed === null || parsed.expiresAt <= now
      ? []
      : [{ entityId, connectionId: parsed.connectionId }];
  });

  const lapsed = Object.keys(all).filter(
    (entityId) => !live.some((each) => each.entityId === entityId),
  );
  if (lapsed.length > 0) await redis.hdel(keys.locks(designId), ...lapsed);

  return live;
}

/**
 * Listen to a design's channel. Returns a function that stops and closes.
 *
 * Its own connection, because a subscribed Redis connection accepts almost
 * nothing else — see `createSubscriber`.
 */
export function subscribe(designId: string, onMessage: (raw: string) => void): () => void {
  const subscriber: Redis = createSubscriber();
  void subscriber.subscribe(channelFor(designId));
  subscriber.on("message", (_channel, raw: string) => {
    onMessage(raw);
  });

  return () => {
    void subscriber.quit();
  };
}
