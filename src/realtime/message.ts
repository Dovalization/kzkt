import { z } from "zod";

import { Command } from "@/design/history";

/**
 * What travels on a design's channel (`docs/MILESTONE-17.md`).
 *
 * **One channel per design carrying a discriminated union**, not a channel per
 * kind. A connection needs all four anyway, so N channels means N subscriptions
 * and N times the subscribe cost for a separation nothing benefits from. A
 * discriminant is also how this codebase already models "several shapes, one
 * slot" — `Command.op`, `ParamSpec.kind`, `Fix.valueFrom.kind`.
 *
 * Parsed on arrival like everything else crossing a boundary. A socket is a
 * boundary in both directions here: the server does not trust the browser, and
 * the browser does not trust a payload that reached it through Redis, because a
 * deploy in the middle of a rollout can have two versions publishing to one
 * channel.
 *
 * This file is the context's pure half and stays fenced with no exemption —
 * schemas only, no socket, no Redis, no React.
 */

/**
 * Who someone is, as far as anyone else in the room is told.
 *
 * **`name` and `image` are absent unless the reader is an editor or the owner.**
 * Same rule as `listHistory`'s authorship and settled for the same reason: a
 * `public` design puts anyone with the link in the room, and serving identity to
 * all of them would broadcast every reader to every other reader
 * (`docs/MILESTONE-17.md` step 0). `connectionId` is always present, because the
 * cursors have to be told apart even when the people cannot be named.
 */
export const Participant = z.object({
  /** Unique per socket, not per person: one person with two tabs is two. */
  connectionId: z.string(),
  /** Stable per person, so two tabs can be collapsed into one roster entry. */
  userId: z.string(),
  name: z.string().nullable().optional(),
  image: z.string().nullable().optional(),
  role: z.enum(["owner", "editor", "viewer"]),
});
export type Participant = z.infer<typeof Participant>;

/**
 * What one participant is allowed to know about another.
 *
 * **Redaction happens at the socket, not in the channel.** One design has one
 * channel and a `PUBLISH` delivers the same bytes to every subscriber, so the
 * rule "names only for editors and the owner" cannot be expressed by what is
 * published. What travels between server instances is the full record — that
 * hop is server-to-server and already trusted — and each socket strips what its
 * own reader is not entitled to on the way out.
 *
 * Which is the same shape `listHistory` uses, one layer further out: there the
 * names are dropped in the SELECT so a viewer's payload never contains them;
 * here they are dropped in the send for the same reason. The boundary is
 * wherever the untrusted reader is.
 */
export const visibleTo = (
  participant: Participant,
  readerRole: Participant["role"],
): Participant =>
  readerRole === "viewer"
    ? { connectionId: participant.connectionId, userId: participant.userId, role: participant.role }
    : participant;

/** A point on the board, in world space — never screen space. */
export const CursorPoint = z.object({ x: z.number(), y: z.number() });
export type CursorPoint = z.infer<typeof CursorPoint>;

/**
 * What a client sends. Deliberately smaller than what it receives: a client
 * says where its pointer is and what it did, and the server decides what that
 * means for everybody else.
 */
export const ClientMessage = z.discriminatedUnion("kind", [
  /**
   * `at` absent means the pointer left the board. Distinct from "has not moved
   * recently", which publishes nothing at all — see the 5Hz budget.
   */
  z.object({ kind: z.literal("cursor"), at: CursorPoint.optional() }),
  /**
   * A command the sender has already applied locally. It is relayed, not
   * validated against the document — the authority for whether it holds is the
   * Server Action that writes it, and this path only distributes.
   */
  z.object({ kind: z.literal("command"), command: Command, label: z.string() }),
  /** Ask for, refresh, or give up a lock on one entity. */
  z.object({
    kind: z.literal("lock"),
    entityId: z.string(),
    intent: z.enum(["acquire", "refresh", "release"]),
  }),
  /**
   * "I was here, I saw up to this position, what did I miss."
   *
   * Sent on a reconnect rather than on a first join, and answered with either a
   * `resumed` carrying the gap or one telling the client to reload. A socket
   * that drops is routine — less routine than the scoping assumed, since
   * `maxDuration` reaches 1800s, but a laptop lid closing does not care about
   * that.
   */
  z.object({ kind: z.literal("resume"), sinceLogPosition: z.number() }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

/**
 * What a client receives.
 *
 * `logPosition` rides on a relayed command because that is the only total order
 * two clients can agree on — there is no room process holding a counter, so it
 * comes from a Redis `INCR`. **Nothing may sort by `createdAt`**: it is stamped
 * by whichever function instance handled the message, Fluid Compute runs many,
 * and their clocks can skew. It is for display.
 */
export const ServerMessage = z.discriminatedUnion("kind", [
  /** The whole roster, sent on join and whenever it changes. */
  z.object({ kind: z.literal("presence"), participants: z.array(Participant) }),
  z.object({
    kind: z.literal("cursor"),
    connectionId: z.string(),
    at: CursorPoint.optional(),
  }),
  z.object({
    kind: z.literal("command"),
    connectionId: z.string(),
    command: Command,
    label: z.string(),
    logPosition: z.number(),
    createdAt: z.string(),
  }),
  /**
   * Who holds what. Sent as the whole map rather than a delta: it is small, it
   * is the state a joiner needs anyway, and a delta stream has to be replayed
   * in order to be correct where a snapshot does not.
   */
  z.object({
    kind: z.literal("locks"),
    held: z.array(z.object({ entityId: z.string(), connectionId: z.string() })),
  }),
  /**
   * The answer to this connection's own `acquire`. Separate from `locks`
   * because only the asker cares, and because a denial has to reach the asker
   * even when the map itself did not change.
   */
  z.object({
    kind: z.literal("lockResult"),
    entityId: z.string(),
    granted: z.boolean(),
  }),
  /**
   * The answer to `resume`. `commands` is what the client missed, oldest first.
   *
   * `mustReload` is the fallback a bounded buffer forces: the gap is older than
   * the buffer reaches, so nobody can say what happened and the honest answer
   * is to fetch the document again. Not an error — the one path that has to
   * exist and be tested rather than left as the case nobody hit locally.
   */
  z.object({
    kind: z.literal("resumed"),
    mustReload: z.boolean(),
    commands: z.array(
      z.object({
        connectionId: z.string(),
        command: Command,
        label: z.string(),
        logPosition: z.number(),
        createdAt: z.string(),
      }),
    ),
  }),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

/**
 * Parse without throwing, for a socket handler that must not die on one bad
 * frame. A message that does not parse is dropped and logged; the connection
 * survives, because taking a whole session down over a single malformed payload
 * is a worse failure than ignoring it.
 */
export const parseClientMessage = (raw: string): ClientMessage | null => {
  try {
    const parsed = ClientMessage.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export const parseServerMessage = (raw: string): ServerMessage | null => {
  try {
    const parsed = ServerMessage.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

/** The one channel a design's traffic travels on. */
export const channelFor = (designId: string): string => `design:${designId}`;
