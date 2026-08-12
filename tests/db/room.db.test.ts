import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  acquireLock,
  bufferPersisted,
  heartbeat,
  heldLocks,
  join,
  leave,
  refreshLock,
  releaseLock,
  replaySince,
  roster,
  subscribe,
} from "@/realtime/storage/room";
import { getRedis } from "@/shared/infra/redis";

import type { Participant, PersistedEntry, ServerMessage } from "@/realtime/message";

/**
 * The room, against a real Redis — `pnpm dev:up` then `pnpm test:db`, the same
 * gate the Postgres suites use.
 *
 * Not faked, for the reason `designs.db.test.ts` gives about Postgres. What is
 * worth proving here is that `SET NX` actually excludes a second holder, that a
 * TTL actually expires a lock nobody released, and that a `PUBLISH` actually
 * reaches a subscriber on another connection. A fake Redis would only prove the
 * fake agrees with itself, and every one of those three is the kind of thing
 * that looks right in the code and is wrong against the server.
 */

const redis = getRedis();

/** Distinct per test, so nothing leaks between them through a shared key. */
const counter = { next: 0 };
const roomId = () => `test-room-${(counter.next++).toString()}`;

const participant = (overrides: Partial<Participant> = {}): Participant => ({
  connectionId: "conn-1",
  userId: "user-1",
  name: "Alice",
  image: null,
  role: "editor",
  ...overrides,
});

const entry = (logPosition: number): PersistedEntry => ({
  ref: `ref-${logPosition.toString()}`,
  command: { op: "setReplicas", nodeId: "api", replicas: logPosition },
  label: `scaled to ${logPosition.toString()}`,
  logPosition,
  createdAt: "2026-08-12T00:00:00.000Z",
});

const persisted = (...positions: number[]): Extract<ServerMessage, { kind: "persisted" }> => ({
  kind: "persisted",
  connectionId: "conn-1",
  entries: positions.map(entry),
});

const settle = async (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(async () => {
  await redis.flushdb();
});

afterAll(async () => {
  await redis.flushdb();
  await redis.quit();
});

describe("presence", () => {
  it("lists who joined, and drops them when they leave", async () => {
    const design = roomId();
    await join(design, participant());
    await join(design, participant({ connectionId: "conn-2", userId: "user-2", name: "Bob" }));

    expect((await roster(design)).map((each) => each.name).sort()).toEqual(["Alice", "Bob"]);

    await leave(design, "conn-2");
    expect((await roster(design)).map((each) => each.name)).toEqual(["Alice"]);
  });

  /**
   * The case there is no close event for. If an instance dies nothing fires, so
   * staleness has to be a property of the data rather than something a handler
   * remembers to clean up.
   */
  it("prunes a participant who stopped saying they were there", async () => {
    const design = roomId();
    await join(design, participant());

    // Backdate the heartbeat past the TTL rather than waiting 30s for it.
    await redis.zadd(`room:{${design}}:presence`, Date.now() - 60_000, "conn-1");

    expect(await roster(design)).toEqual([]);
    // Pruned from both structures, not just the one that is read for staleness.
    expect(await redis.hlen(`room:{${design}}:participants`)).toBe(0);
  });

  it("keeps a participant alive on a heartbeat", async () => {
    const design = roomId();
    await join(design, participant());
    await redis.zadd(`room:{${design}}:presence`, Date.now() - 60_000, "conn-1");

    await heartbeat(design, participant());

    expect((await roster(design)).map((each) => each.connectionId)).toEqual(["conn-1"]);
  });
});

/**
 * The failure this pins is invisible for five minutes and then total.
 *
 * `join` puts a TTL on both presence keys; a heartbeat that only wrote the
 * score let them expire, and the next write recreated the ZSET while the
 * participants hash stayed gone — so `roster` saw live connection ids it could
 * not name and dropped every one. Found with two real sessions, where everybody
 * simply vanished from everybody's screen while still connected.
 */
describe("the roster's own lifetime", () => {
  it("pushes both keys' expiries out on a heartbeat", async () => {
    const design = roomId();
    await join(design, participant());
    // Wind both down to something a heartbeat has to visibly rescue.
    await redis.pexpire(`room:{${design}}:presence`, 400);
    await redis.pexpire(`room:{${design}}:participants`, 400);

    await heartbeat(design, participant());

    expect(await redis.pttl(`room:{${design}}:presence`)).toBeGreaterThan(1_000);
    expect(await redis.pttl(`room:{${design}}:participants`)).toBeGreaterThan(1_000);
  });

  /**
   * And repairs a room that already lost its names, rather than only avoiding
   * losing them. A TTL refresh cannot resurrect a key that has gone, so a
   * heartbeat that merely pushed the expiry out would leave an empty roster
   * nobody could rejoin their way out of.
   */
  it("rebuilds a participant record that has already expired", async () => {
    const design = roomId();
    await join(design, participant());
    await redis.del(`room:{${design}}:participants`);
    expect(await roster(design)).toEqual([]);

    await heartbeat(design, participant());

    expect((await roster(design)).map((each) => each.connectionId)).toEqual(["conn-1"]);
  });
});

describe("the replay buffer", () => {
  it("returns what a client missed, oldest first", async () => {
    const design = roomId();
    await bufferPersisted(design, persisted(1, 2, 3, 4));

    const missed = await replaySince(design, 2);

    expect(missed?.map((each) => each.logPosition)).toEqual([3, 4]);
  });

  it("returns nothing when the client is already current", async () => {
    const design = roomId();
    await bufferPersisted(design, persisted(1));

    expect(await replaySince(design, 1)).toEqual([]);
  });

  /**
   * The fallback the scoping insisted has to exist and be tested rather than
   * left as the case nobody hit locally. `null` means "I cannot tell you what
   * you missed" — the client reloads in full.
   */
  it("gives up when the client is older than the buffer reaches", async () => {
    const design = roomId();
    await bufferPersisted(design, persisted(50, 51, 52));

    expect(await replaySince(design, 3)).toBeNull();
  });

  it("has nothing to say about a room with no traffic", async () => {
    expect(await replaySince(roomId(), 0)).toEqual([]);
  });
});

describe("locks", () => {
  it("grants the first asker and refuses the second", async () => {
    const design = roomId();

    expect(await acquireLock(design, "node-a", "conn-1")).toEqual({
      granted: true,
      heldBy: "conn-1",
    });
    expect(await acquireLock(design, "node-a", "conn-2")).toEqual({
      granted: false,
      heldBy: "conn-1",
    });
  });

  it("does not let one entity's lock block another", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");

    expect((await acquireLock(design, "node-b", "conn-2")).granted).toBe(true);
  });

  it("frees an entity once its holder releases", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");

    await releaseLock(design, "node-a", "conn-1");

    expect((await acquireLock(design, "node-a", "conn-2")).granted).toBe(true);
  });

  /**
   * Compare-and-act, because between a GET and a DEL somebody else can take a
   * lock that lapsed — and releasing it then would hand their entity away.
   */
  it("ignores a release from somebody who does not hold it", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");

    await releaseLock(design, "node-a", "conn-2");

    expect((await acquireLock(design, "node-a", "conn-3")).granted).toBe(false);
  });

  it("ignores a refresh from somebody who does not hold it", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");

    expect(await refreshLock(design, "node-a", "conn-2")).toBe(false);
    expect(await refreshLock(design, "node-a", "conn-1")).toBe(true);
  });

  /**
   * The whole reason locks are TTL-based: an ungraceful disconnect fires no
   * close event, so the lock has to let go by itself.
   */
  it("expires without a refresh, so a dead client leaves nothing stuck", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");
    // Wind the lease into the past rather than waiting the real fifteen
    // seconds. Expiry is a timestamp in the value now, not a TTL on a key of
    // its own — and this is testing that a lapsed lock frees up, not what the
    // constant happens to be.
    await redis.hset(`room:{${design}}:locks`, "node-a", `conn-1:${(Date.now() - 1).toString()}`);

    expect((await acquireLock(design, "node-a", "conn-2")).granted).toBe(true);
  });

  /**
   * `SET NX` could not express this: with a key per lock, "already mine" and
   * "somebody else's" are the same absent-or-present question. Re-acquiring
   * your own lock has to work, because that is what a second mutation of a node
   * you are already editing does.
   */
  it("lets the holder take its own lock again", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");

    expect(await acquireLock(design, "node-a", "conn-1")).toEqual({
      granted: true,
      heldBy: "conn-1",
    });
  });

  it("names the holder when it refuses", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");

    expect(await acquireLock(design, "node-a", "conn-2")).toEqual({
      granted: false,
      heldBy: "conn-1",
    });
  });

  it("keeps two entities apart in the one hash", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");

    expect((await acquireLock(design, "node-b", "conn-2")).granted).toBe(true);
    expect((await heldLocks(design)).length).toBe(2);
  });

  /** Pruned on read, so a room edited once does not carry that entity forever. */
  it("drops a lapsed lock from the hash as it reads", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");
    await redis.hset(`room:{${design}}:locks`, "node-a", `conn-1:${(Date.now() - 1).toString()}`);

    expect(await heldLocks(design)).toEqual([]);
    expect(await redis.hlen(`room:{${design}}:locks`)).toBe(0);
  });

  it("refuses to refresh or release a lock that is not yours", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");

    expect(await refreshLock(design, "node-a", "conn-2")).toBe(false);
    await releaseLock(design, "node-a", "conn-2");

    expect(await heldLocks(design)).toEqual([{ entityId: "node-a", connectionId: "conn-1" }]);
  });

  it("reports everything held in the room", async () => {
    const design = roomId();
    await acquireLock(design, "node-a", "conn-1");
    await acquireLock(design, "edge-x", "conn-2");

    const held = await heldLocks(design);

    expect([...held].sort((a, b) => a.entityId.localeCompare(b.entityId))).toEqual([
      { entityId: "edge-x", connectionId: "conn-2" },
      { entityId: "node-a", connectionId: "conn-1" },
    ]);
  });
});

/**
 * The claim the whole transport rests on: two isolated function instances can
 * talk, because Redis is the message bus between them. A subscriber on its own
 * connection is what makes that work, and is also the thing easiest to get
 * subtly wrong — a subscribed connection accepts almost nothing else.
 */
describe("pub/sub", () => {
  it("delivers a persisted batch to a subscriber on another connection", async () => {
    const design = roomId();
    const received: string[] = [];
    const stop = subscribe(design, (raw) => received.push(raw));

    // Subscribing is asynchronous; publishing into a channel nobody has joined
    // yet is a silent no-op, which would make this pass for the wrong reason.
    await settle(150);
    await bufferPersisted(design, persisted(7));
    await settle(150);
    stop();

    expect(received).toHaveLength(1);
    expect(JSON.parse(received[0] ?? "{}")).toMatchObject({
      kind: "persisted",
      entries: [{ logPosition: 7 }],
    });
  });

  it("does not deliver another design's traffic", async () => {
    const mine = roomId();
    const theirs = roomId();
    const received: string[] = [];
    const stop = subscribe(mine, (raw) => received.push(raw));

    await settle(150);
    await bufferPersisted(theirs, persisted(1));
    await settle(150);
    stop();

    expect(received).toEqual([]);
  });
});
