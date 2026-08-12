import { connection } from "next/server";

import { experimental_upgradeWebSocket } from "@vercel/functions";
import { z } from "zod";

import { getDesignAccess } from "@/design/storage/designs";
import { latestLogPosition } from "@/design/storage/history";
import { designRoleFor } from "@/design/storage/permissions";
import {
  parseClientMessage,
  parseServerMessage,
  type Participant,
  type ServerMessage,
  visibleTo,
} from "@/realtime/message";
import * as room from "@/realtime/storage/room";
import { currentUser } from "@/shared/infra/auth";
import { isRealtimeConfigured } from "@/shared/infra/redis";

/**
 * A design's room, as a WebSocket.
 *
 * **The whole argument for choosing Vercel over a Durable Object is the four
 * lines below the comment about auth.** This is the same Next app, so the
 * session and the role come from `currentUser()` and `designRoleFor` — the two
 * calls `[id]/page.tsx` already makes — and the entire short-lived-JWT design a
 * separate realtime host would need evaporates. Every one of those checks
 * happens BEFORE the upgrade, so a connection that should not exist is a 401 or
 * a 404 rather than an open socket that gets policed later.
 *
 * The state behind it is `realtime/storage/room.ts`; this file is the socket and
 * the policy, and holds neither Redis keys nor message shapes.
 */

/**
 * Thirty minutes, which is the ceiling the App Router documents.
 *
 * The scoping assumed the socket was capped short and built reconnect-and-resync
 * around that; the gate found otherwise (`docs/MILESTONE-17.md` step 0). Set
 * explicitly rather than left at the default: the reconnect cadence is a
 * property of this number, and a default that changes underneath would change
 * it silently.
 */
export const maxDuration = 1800;

/** How often a connection says it is still there, comfortably inside the 30s TTL. */
const HEARTBEAT_MS = 10_000;

interface RouteContext {
  params: Promise<{ designId: string }>;
}

/** A URL is user input. Same check `[id]/page.tsx` makes, for the same reason. */
const Params = z.object({ designId: z.string().min(1) });

export async function GET(_request: Request, context: RouteContext) {
  // Opts this route out of static prerendering, which the WebSocket docs
  // require before an upgrade. Everything below is dynamic anyway — a session
  // read cannot be prerendered — but the upgrade is not a normal response and
  // the framework has to be told before one is returned.
  await connection();

  const parsed = Params.safeParse(await context.params);
  if (!parsed.success) return new Response("Not found", { status: 404 });
  const { designId } = parsed.data;

  // Auth first, and before the upgrade. See the note above — this is the
  // decision the transport was chosen for.
  const userId = (await currentUser())?.id;
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const access = await getDesignAccess(designId);
  const role = access && designRoleFor(userId, access, access.collaborators);
  // 404, not 403, matching every other read path: an id that answers
  // differently when it exists is an enumeration oracle.
  if (!access || !role) return new Response("Not found", { status: 404 });

  // A supported configuration rather than a failure — with no Redis the board
  // is single-player, which invariant 6 requires it to be anyway. 503 so the
  // client can tell "not available" from "not allowed" and stop retrying.
  if (!isRealtimeConfigured()) {
    return new Response("Realtime is not configured", { status: 503 });
  }

  const owner = access.collaborators.find((each) => each.userId === userId);
  const self: Participant = {
    // Per socket, not per person: one person with two tabs is two cursors, and
    // collapsing them is the roster's job rather than this one's.
    connectionId: crypto.randomUUID(),
    userId,
    name: owner?.name ?? access.owner.name ?? null,
    image: owner?.image ?? access.owner.image ?? null,
    role,
  };

  return experimental_upgradeWebSocket((socket) => {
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
    } = { stopSubscription: null, heartbeat: null, locks: new Set(), closed: false };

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
          participants: message.participants.map((each) => visibleTo(each, role)),
        });
        return;
      }

      // A client does not need its own cursor echoed back, and dropping it here
      // is cheaper than every client filtering its own id out.
      if (message.kind === "cursor" && message.connectionId === self.connectionId) return;

      send(message);
    };

    const announce = async () => {
      await room.publish(designId, { kind: "presence", participants: await room.roster(designId) });
    };

    const open = async () => {
      await room.join(designId, self);
      // The counter has to start where Postgres left off, or the first relayed
      // command collides with a position the log already holds.
      await room.seedSequence(designId, await latestLogPosition(designId));

      connection.stopSubscription = room.subscribe(designId, forward);

      // What a joiner needs before anything happens: who is here, and what is
      // already taken.
      send({
        kind: "presence",
        participants: (await room.roster(designId)).map((each) => visibleTo(each, role)),
      });
      send({ kind: "locks", held: await room.heldLocks(designId) });
      await announce();

      connection.heartbeat = setInterval(() => {
        void room.heartbeat(designId, self.connectionId);
      }, HEARTBEAT_MS);
    };

    const handle = async (raw: string) => {
      const message = parseClientMessage(raw);
      if (message === null) return;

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
      if (role === "viewer") return;

      if (message.kind === "command") {
        await room.relayCommand(designId, {
          kind: "command",
          connectionId: self.connectionId,
          command: message.command,
          label: message.label,
          logPosition: await room.nextLogPosition(designId),
          // Descriptive only. Fluid Compute runs many instances and their
          // clocks skew, so nothing may ever sort by this — `logPosition` is
          // the order (`docs/MILESTONE-17.md`).
          createdAt: new Date().toISOString(),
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
      connection.closed = true;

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

    socket.on("message", (data) => {
      void handle(typeof data === "string" ? data : data.toString());
    });
    socket.on("close", () => void close());
    socket.on("error", () => void close());

    return open();
  });
}
