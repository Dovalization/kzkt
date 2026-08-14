import { connection } from "next/server";

import { experimental_upgradeWebSocket } from "@vercel/functions";
import { z } from "zod";

import { participantFor } from "@/realtime/storage/participant";
import { openSession } from "@/realtime/storage/session";
import { currentUser } from "@/shared/infra/auth";
import { isRealtimeConfigured } from "@/shared/infra/redis";

/**
 * A design's room, as a WebSocket.
 *
 * **The whole argument for choosing Vercel over a Durable Object is that this
 * file can call `currentUser()`.** It is the same Next app, so the session and
 * the role come from the two calls `[id]/page.tsx` already makes, and the entire
 * short-lived-JWT design a separate realtime host would need evaporates. Every
 * check happens BEFORE the upgrade, so a connection that should not exist is a
 * 401 or a 404 rather than an open socket policed afterwards.
 *
 * Everything past the upgrade is `openSession`, shared with the local dev server
 * — see that file for why there are two adapters at all.
 */

/**
 * Thirty minutes, the ceiling the App Router documents.
 *
 * The scoping assumed the socket was capped short and built reconnect-and-resync
 * around that; the gate found otherwise (`docs/MILESTONE-17.md` step 0). Set
 * explicitly rather than left at the default: the reconnect cadence is a
 * property of this number, and a default that moved would change it silently.
 */
export const maxDuration = 1800;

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

  const userId = (await currentUser())?.id;
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const self = await participantFor(designId, userId);
  // 404, not 403, matching every other read path: an id that answers
  // differently when it exists is an enumeration oracle.
  if (self === null) return new Response("Not found", { status: 404 });

  // A supported configuration rather than a failure — with no Redis the board
  // is single-player, which invariant 6 requires it to be anyway. 503 so the
  // client can tell "not available" from "not allowed" and stop retrying.
  if (!isRealtimeConfigured()) {
    return new Response("Realtime is not configured", { status: 503 });
  }

  return experimental_upgradeWebSocket((socket) => {
    // Synchronously, all of it. `openSession` returns before the join has
    // finished precisely so the listener can go on now — a client sends `resume`
    // the instant the handshake completes, and a frame that arrives before this
    // socket has a listener is dropped, not queued.
    const session = openSession(
      designId,
      self,
      {
        send: (data) => {
          socket.send(data);
        },
        // 1 is `OPEN` — the numeric literal because this socket is the runtime's
        // own object and does not carry the class constants a `ws` instance does.
        isOpen: () => socket.readyState === 1,
      },
      // The same call this route already made to decide whether to upgrade,
      // asked again while the socket is open — authorisation at the upgrade is a
      // decision about a moment, and this one lasts half an hour.
      () => participantFor(designId, userId),
    );

    socket.on("message", (data) => {
      void session.receive(typeof data === "string" ? data : data.toString());
    });
    socket.on("close", () => void session.close());
    socket.on("error", () => void session.close());
  });
}
