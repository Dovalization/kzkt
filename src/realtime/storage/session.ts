import "server-only";

import {
  parseClientMessage,
  parseServerMessage,
  type Participant,
  type ServerMessage,
  visibleTo,
} from "@/realtime/message";
import * as room from "@/realtime/storage/room";

/**
 * One person's connection to a room, independent of how the socket was opened.
 *
 * **This exists because the upgrade cannot run locally and the behaviour has to
 * anyway.** `@vercel/functions` reads `ctx.upgradeWebSocket` off a context the
 * Vercel runtime injects and throws without one, so `next dev` cannot open a
 * socket at all — established from the package source, not inferred. Two
 * adapters call this instead: the route (`app/api/rooms/[designId]/route.ts`)
 * in production, and `scripts/dev-realtime.ts` locally.
 *
 * What is duplicated between them is the upgrade and nothing else. Presence,
 * ordering, relay, locks and redaction are here, once — which is the whole
 * point, since a second copy of any of those would be a second thing to get
 * wrong and the local one would be the one nobody deploys.
 *
 * It also makes the behaviour testable with no socket at all: `RoomSocket` is
 * two methods, and a fake that records what it was sent is enough to exercise
 * everything below. That recovers most of what the platform took away.
 */

/** As much of a WebSocket as a session needs. Both adapters satisfy it. */
export interface RoomSocket {
  send: (data: string) => void;
  /**
   * Whether this socket is still connected, asked once per heartbeat.
   *
   * Required rather than optional so a new adapter has to answer it. Without
   * it a session whose close event never arrived heartbeated forever, and
   * because the presence TTL is pushed out BY that heartbeat, the safety net
   * could never fire — the ghost kept resetting it. Two closed browser tabs
   * left two participants in the roster indefinitely.
   */
  isOpen: () => boolean;
}

export interface RoomSession {
  /**
   * Resolves when the join has finished — the roster written, the channel
   * subscribed, presence and locks sent.
   *
   * Exposed because it is a real fact about a session and not only a test seam:
   * `receive` and `close` both wait on it, so a caller that wants to know the
   * room is actually up asks the same question they do rather than a second one.
   */
  ready: Promise<void>;
  /** A frame arrived from this connection's client. */
  receive: (raw: string) => Promise<void>;
  /** The socket went away, gracefully or not. */
  close: () => Promise<void>;
}

/** How often a connection says it is still there, comfortably inside the 30s TTL. */
const HEARTBEAT_MS = 10_000;

/**
 * How many heartbeats between asking Postgres whether this connection should
 * still exist. Six, so a revoked role is out within a minute.
 *
 * Slower than the heartbeat on purpose: liveness is Redis and costs nothing,
 * authorisation is a Postgres read and would otherwise be one query per
 * connection every ten seconds for an answer that almost never changes. A
 * minute is the honest trade — long enough to be cheap, short enough that
 * "I removed them" is true before anyone asks again.
 */
const REVALIDATE_EVERY = 6;

/**
 * Returns SYNCHRONOUSLY, and that is load-bearing.
 *
 * It used to be `async`, so an adapter could only attach its message listener
 * after this resolved — which is four Redis round trips. A client sends `resume`
 * the instant the handshake completes, and a socket with no listener yet drops
 * the event, so **every reconnect asked what it had missed and was never
 * heard**: no gap, no `mustReload`, just a client quietly diverging. Found over
 * a real socket by sending the identical frame a second later and watching it be
 * answered.
 *
 * Returning synchronously makes that unrepresentable rather than merely fixed.
 * An adapter attaches its listener immediately, `receive` queues behind `ready`,
 * and a frame that arrives mid-join is handled after it — so the next adapter
 * cannot get this wrong, because there is nothing left for it to remember.
 */
export function openSession(
  designId: string,
  self: Participant,
  socket: RoomSocket,
  /**
   * Whether this person still has the role they connected with — asked again
   * periodically, and `null` for gone.
   *
   * **Authorisation happens once, at the upgrade, and a socket lives up to
   * thirty minutes.** So an owner who removes a collaborator, or takes a public
   * link back to private, was telling them nothing: they kept presence,
   * cursors, locks and command relay until the socket happened to drop. Their
   * relayed commands reached every other board, and a peer's autosave could
   * make them durable — which is the same revocation gap that showed up in
   * `docs/MILESTONE-17.md`, step 10.
   *
   * Passed in rather than imported so this module keeps knowing nothing about
   * where a role comes from — the same split that lets both adapters supply
   * `participantFor` and neither invent its own permission model.
   *
   * Optional because the answer is only ever "close it", and a caller with no
   * way to ask is no worse off than before this existed. A downgrade closes
   * too: reconnecting picks the new role up through the path that already
   * computes it, where mutating `self.role` live would need every branch below
   * to be re-read for what it assumed at join.
   *
   * It cannot see a SIGN-OUT. Sessions are JWTs (`auth.ts`), so there is no
   * server-side record to revoke — a signed-out cookie is gone from the
   * browser and the token stays valid until it expires. That half is closed
   * cooperatively, by the client dropping its own socket.
   */
  revalidate?: () => Promise<Participant | null>,
): RoomSession {
  /**
   * The one piece of mutable state here, isolated behind a const-owned object
   * — the house rule for when mutation is genuinely required.
   */
  const connection: {
    stopSubscription: (() => void) | null;
    heartbeat: ReturnType<typeof setInterval> | null;
    /** Entities this socket holds, so a close can let go of all of them. */
    locks: Set<string>;
    closed: boolean;
    /** Heartbeats since the last authorisation check. */
    beats: number;
  } = { stopSubscription: null, heartbeat: null, locks: new Set(), closed: false, beats: 0 };

  const send = (message: ServerMessage) => {
    if (connection.closed) return;
    socket.send(JSON.stringify(message));
  };

  /**
   * Everything arriving from Redis is re-parsed before it is forwarded.
   *
   * A socket is a boundary in both directions: the browser is not trusted, and
   * neither is a payload that reached this instance through a channel a
   * half-rolled-out deploy may also be publishing to.
   */
  const forward = (raw: string) => {
    const message = parseServerMessage(raw);
    if (message === null) return;

    // Redaction on the way out, because one channel delivers one payload to
    // everybody — see `visibleTo`.
    if (message.kind === "presence") {
      send({
        kind: "presence",
        you: self.connectionId,
        participants: message.participants.map((each) => visibleTo(each, self.role)),
      });
      return;
    }

    // A client does not need its own cursor echoed back, and dropping it here
    // is cheaper than every client filtering its own id out.
    if (message.kind === "cursor" && message.connectionId === self.connectionId) return;

    send(message);
  };

  const announce = async () => {
    // `you` is a placeholder on the channel and is overwritten per socket in
    // `forward` — one payload reaches everybody, and whose connection it is
    // differs for each of them.
    await room.publish(designId, {
      kind: "presence",
      you: "",
      participants: await room.roster(designId),
    });
  };

  const ready = (async () => {
    await room.join(designId, self);

    connection.stopSubscription = room.subscribe(designId, forward);

    // What a joiner needs before anything happens: who is here, and what is
    // already taken.
    send({
      kind: "presence",
      you: self.connectionId,
      participants: (await room.roster(designId)).map((each) => visibleTo(each, self.role)),
    });
    send({ kind: "locks", held: await room.heldLocks(designId) });
    await announce();

    connection.heartbeat = setInterval(() => {
      /*
       * Say nothing on behalf of a socket that is gone.
       *
       * The close event is the normal way a session ends, and this is what
       * happens when it never arrives. Checked here rather than anywhere else
       * because a heartbeat is the one thing that runs on its own: every other
       * path is driven by a frame from a client that is, by definition, still
       * there. A dead session that keeps asserting liveness is worse than one
       * that lingers, since it also keeps pushing out the TTL meant to collect
       * it.
       */
      if (!socket.isOpen()) {
        void close();
        return;
      }

      void room.heartbeat(designId, self);
      /*
       * And the locks this connection holds, refreshed HERE rather than by the
       * client.
       *
       * The client used to do it on a 7s timer against a 15s lease, which Chrome
       * throttles to roughly once a minute the moment its tab is backgrounded —
       * so switching tabs silently dropped every lock you held while you were
       * still connected, and the next person to try the node was granted it.
       * Found with two sessions; presence hid the same shape by already being
       * refreshed from here.
       *
       * The server has no such problem, already runs this interval, and already
       * knows exactly what this connection holds.
       */
      for (const entityId of connection.locks) {
        void room.refreshLock(designId, entityId, self.connectionId);
      }

      connection.beats += 1;
      if (revalidate === undefined || connection.beats % REVALIDATE_EVERY !== 0) return;

      void revalidate().then(
        (still) => {
          if (connection.closed) return;
          // Gone, or not what they connected as. Closed rather than downgraded
          // — see the parameter's own note.
          if (still === null || still.role !== self.role) {
            send({ kind: "revoked" });
            void close();
          }
        },
        () => {
          /*
           * A failed read is not a revocation.
           *
           * Postgres being briefly unreachable would otherwise disconnect every
           * editor in every room at once — an outage amplified into a
           * stampede, to enforce a change that probably did not happen. The
           * next beat asks again.
           */
        },
      );
    }, HEARTBEAT_MS);
  })();

  /*
   * A session nobody ever sends to must not surface as an unhandled rejection.
   * The failure still reaches `receive` and `close`, which await this same
   * promise — this only says "somebody is looking".
   */
  void ready.catch(() => undefined);

  const receive = async (raw: string) => {
    // Queued behind the join rather than racing it. Frames that arrive mid-join
    // resume in arrival order, because that is the order they awaited in.
    await ready.catch(() => undefined);

    const message = parseClientMessage(raw);
    if (message === null || connection.closed) return;

    if (message.kind === "resume") {
      const missed = await room.replaySince(designId, message.sinceLogPosition);
      send(
        missed === null
          ? { kind: "resumed", mustReload: true, entries: [] }
          : { kind: "resumed", mustReload: false, entries: missed },
      );
      return;
    }

    if (message.kind === "cursor") {
      await room.publish(designId, {
        kind: "cursor",
        connectionId: self.connectionId,
        ...(message.at === undefined ? {} : { at: message.at }),
      });
      return;
    }

    // Defence in depth behind the Server Action that already refuses the
    // write: a viewer's command never reaches anybody else's board either.
    if (self.role === "viewer") {
      /*
       * With one answer owed on the way past.
       *
       * A viewer may still SELECT, and selecting is what claims a node, so a
       * viewer's acquire arrives here like anybody's. Refused — a viewer
       * holding a node would block an editor over an edit it cannot make — but
       * refused OUT LOUD, because the asker holds its own unsaved edits back
       * until every claim it made has been settled (`pendingRelay`). Dropping
       * this silently is a claim that never resolves.
       */
      if (message.kind === "lock" && message.intent === "acquire") {
        send({ kind: "lockResult", entityId: message.entityId, granted: false });
      }
      return;
    }

    // Liveness: straight to the channel, no position and no buffer. Nothing
    // here is durable until its writer says Postgres took it, below.
    if (message.kind === "command") {
      await room.publish(designId, {
        kind: "command",
        connectionId: self.connectionId,
        ref: message.ref,
        command: message.command,
        label: message.label,
      });
      return;
    }

    /*
     * The traffic model, whole.
     *
     * Published like a cursor rather than buffered like a command: it has no
     * position, so there is nothing for a resume to replay it in order WITH,
     * and a client that reconnects refetches the design whose row already
     * carries it. Below the viewer gate, so a viewer changing the traffic model
     * reaches nobody — the same defence in depth a command gets.
     */
    if (message.kind === "workload") {
      await room.publish(designId, {
        kind: "workload",
        connectionId: self.connectionId,
        workload: message.workload,
      });
      return;
    }

    /*
     * Ordering: the writer reporting what Postgres assigned.
     *
     * Taken on trust in the same sense the command above is — this connection
     * is an editor, and the position it names came from a `saveDesign` scoped
     * to its own session. The relay distributes; it does not adjudicate. What
     * stops a bad position mattering is `@@unique([designId, logPosition])`,
     * which has already accepted this one by the time it is sent.
     */
    if (message.kind === "persisted") {
      if (message.entries.length === 0) return;
      await room.bufferPersisted(designId, {
        kind: "persisted",
        connectionId: self.connectionId,
        entries: message.entries,
      });
      return;
    }

    if (message.intent === "release") {
      connection.locks.delete(message.entityId);
      await room.releaseLock(designId, message.entityId, self.connectionId);
      await room.publish(designId, { kind: "locks", held: await room.heldLocks(designId) });
      return;
    }

    if (message.intent === "refresh") {
      await room.refreshLock(designId, message.entityId, self.connectionId);
      return;
    }

    const { granted } = await room.acquireLock(designId, message.entityId, self.connectionId);
    if (granted) connection.locks.add(message.entityId);
    // Only the asker cares about the answer, and a denial has to reach them
    // even though the map did not change.
    send({ kind: "lockResult", entityId: message.entityId, granted });
    if (granted) {
      await room.publish(designId, { kind: "locks", held: await room.heldLocks(designId) });
    }
  };

  const close = async () => {
    if (connection.closed) return;
    // Latched BEFORE the wait, so a second close during it is still a no-op and
    // the join's own presence and locks frames are suppressed on the way past.
    connection.closed = true;

    /*
     * Waits for the join even though it is being abandoned.
     *
     * A socket that dies mid-setup would otherwise tear down a subscription and
     * an interval that do not exist yet, and the join would create both a moment
     * later with nobody left to clear them — a leak per connection that fails
     * early, which is exactly the connection most likely to fail again.
     */
    await ready.catch(() => undefined);

    if (connection.heartbeat !== null) clearInterval(connection.heartbeat);
    connection.stopSubscription?.();

    // Released rather than left to expire. The TTL is the safety net for the
    // case where no close event fires at all; when one does, holding somebody
    // else's entity for fifteen more seconds is just rudeness.
    await Promise.all(
      [...connection.locks].map((entityId) =>
        room.releaseLock(designId, entityId, self.connectionId),
      ),
    );
    await room.leave(designId, self.connectionId);
    await announce();
    await room.publish(designId, { kind: "locks", held: await room.heldLocks(designId) });
  };

  return { ready, receive, close };
}
