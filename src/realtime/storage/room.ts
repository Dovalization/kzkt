import "server-only";

import { channelFor, Participant, type ServerMessage } from "@/realtime/message";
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
  /** STRING counter. The only total order two clients can agree on. */
  sequence: (designId: string) => `room:{${designId}}:seq`,
  /** LIST of relayed commands, newest first, capped at REPLAY_LENGTH. */
  replay: (designId: string) => `room:{${designId}}:replay`,
  /** STRING: connectionId that holds it. TTL is the release nobody has to send. */
  lock: (designId: string, entityId: string) => `room:{${designId}}:lock:${entityId}`,
};

/**
 * `{designId}` is braced in every key above so Redis Cluster hashes them to one
 * slot. Upstash is not a cluster today, but a multi-key operation across slots
 * is the kind of thing that works locally and fails only in production — and
 * the braces cost nothing to write now.
 */

export interface JoinedParticipant {
  connectionId: string;
  userId: string;
  name: string | null;
  image: string | null;
  role: "owner" | "editor" | "viewer";
}

/**
 * Announce a connection and take the current roster.
 *
 * One pipeline rather than four round trips — latency as much as price, since
 * Upstash bills per command.
 */
export async function join(designId: string, participant: JoinedParticipant): Promise<void> {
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

/** Keep this connection in the roster. Cheaper than a rejoin: one command. */
export async function heartbeat(designId: string, connectionId: string): Promise<void> {
  await getRedis().zadd(keys.presence(designId), Date.now(), connectionId);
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

/**
 * Seed the order counter from Postgres's tip, once per room.
 *
 * `SET NX` so a room that is already running keeps counting rather than
 * restarting at the database's idea of the tip, which is behind by however many
 * commands are in flight. Called on the first join; harmless on every other.
 *
 * **This is the reconciliation the scoping did not name.** Phase 16 assigns
 * `logPosition` in `appendHistory` as `max + 1`, and this phase needs an order
 * before any write happens. Two allocators for one field is a bug waiting to
 * be found by `@@unique([designId, logPosition])`, so Redis allocates and
 * Postgres records what it was given — which means `appendHistory` has to stop
 * computing positions once the relay is live. Step 4's work; noted here because
 * this is the line that creates the obligation.
 */
export async function seedSequence(designId: string, databaseTip: number): Promise<void> {
  // Stringified because `ioredis` types the value as string|Buffer, and `INCR`
  // reads it back as a number regardless — Redis stores every value as bytes.
  await getRedis().set(keys.sequence(designId), databaseTip.toString(), "NX");
}

/** The next position, atomically. There is no room process to hold a counter. */
export async function nextLogPosition(designId: string): Promise<number> {
  return getRedis().incr(keys.sequence(designId));
}

export async function publish(designId: string, message: ServerMessage): Promise<void> {
  await getRedis().publish(channelFor(designId), JSON.stringify(message));
}

/**
 * Relay a command: order it, remember it, send it — as one pipeline.
 *
 * Four commands rather than one `PUBLISH` because a reconnecting client needs
 * to catch up on what it missed, and the only place that can come from is a
 * buffer written at relay time.
 */
export async function relayCommand(
  designId: string,
  message: Extract<ServerMessage, { kind: "command" }>,
): Promise<void> {
  const payload = JSON.stringify(message);
  await getRedis()
    .pipeline()
    .lpush(keys.replay(designId), payload)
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
): Promise<Extract<ServerMessage, { kind: "command" }>[] | null> {
  const raw = await getRedis().lrange(keys.replay(designId), 0, -1);
  if (raw.length === 0) return [];

  const parsed = raw.flatMap((entry) => {
    const value = JSON.parse(entry) as { kind?: string; logPosition?: number };
    return value.kind === "command" && typeof value.logPosition === "number"
      ? [value as Extract<ServerMessage, { kind: "command" }>]
      : [];
  });

  // `LPUSH` makes the list newest-first, so the last element is the oldest the
  // buffer still holds. If the client is behind that, the gap is unservable.
  const oldest = parsed[parsed.length - 1]?.logPosition;
  if (oldest !== undefined && oldest > sinceLogPosition + 1) return null;

  return parsed.filter((each) => each.logPosition > sinceLogPosition).reverse();
}

/**
 * Take a lock, or find out somebody else has it.
 *
 * `SET NX PX` is the whole mechanism: atomic, and the TTL is a release that
 * needs no close event. Returns the holder either way, so a denial can say who
 * rather than just no.
 */
export async function acquireLock(
  designId: string,
  entityId: string,
  connectionId: string,
): Promise<{ granted: boolean; heldBy: string }> {
  const redis = getRedis();
  const key = keys.lock(designId, entityId);

  const taken = await redis.set(key, connectionId, "PX", LOCK_TTL_MS, "NX");
  if (taken === "OK") return { granted: true, heldBy: connectionId };

  const holder = await redis.get(key);
  // Expired between the SET and the GET — rare, and the honest answer is to let
  // the caller ask again rather than to claim it for them here.
  return { granted: false, heldBy: holder ?? connectionId };
}

/**
 * Extend or drop a lock, but only if it is still ours.
 *
 * Compare-and-act in Lua because the check and the write have to be one step:
 * between a `GET` and a `PEXPIRE`, the TTL can lapse and somebody else can take
 * it, and the refresh would then extend a lock we no longer hold.
 */
const REFRESH_IF_MINE = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
end
return 0
`;

const RELEASE_IF_MINE = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

export async function refreshLock(
  designId: string,
  entityId: string,
  connectionId: string,
): Promise<boolean> {
  const result = await getRedis().eval(
    REFRESH_IF_MINE,
    1,
    keys.lock(designId, entityId),
    connectionId,
    LOCK_TTL_MS,
  );
  return result === 1;
}

export async function releaseLock(
  designId: string,
  entityId: string,
  connectionId: string,
): Promise<void> {
  await getRedis().eval(RELEASE_IF_MINE, 1, keys.lock(designId, entityId), connectionId);
}

/**
 * Every lock currently held in this room.
 *
 * `SCAN` rather than `KEYS`, which blocks the server — a habit worth keeping
 * even at a scale where it would not matter, because the scale is not a
 * property of the code.
 */
export async function heldLocks(
  designId: string,
): Promise<{ entityId: string; connectionId: string }[]> {
  const redis = getRedis();
  const prefix = keys.lock(designId, "");
  const found: string[] = [];

  const scan = async (cursor: string): Promise<void> => {
    const [next, batch] = await redis.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 100);
    found.push(...batch);
    if (next !== "0") await scan(next);
  };
  await scan("0");

  if (found.length === 0) return [];

  const holders = await redis.mget(...found);
  return found.flatMap((key, index) => {
    const connectionId = holders[index];
    return connectionId == null ? [] : [{ entityId: key.slice(prefix.length), connectionId }];
  });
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
