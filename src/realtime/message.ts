import { z } from "zod";

import { Command } from "@/design/history";
import { WorkloadSpec } from "@/simulation/workload";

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
 * A command that is in Postgres, with the position Postgres gave it.
 *
 * **The relay does not allocate positions and cannot** — step 2.5. `logPosition`
 * is a durable column under `@@unique([designId, logPosition])`, decided by
 * `appendHistory` inside the same transaction as the design write, so a number
 * exists only once the row it belongs to does.
 *
 * Carries the command and label as well as the position, rather than being a
 * bare `{ ref, logPosition }` acknowledgement, for two reasons: the replay
 * buffer is built from these and a resuming client never saw the live relay,
 * and a client that joined between somebody's relay and their save has the
 * position for a command it does not have.
 *
 * That also keeps the server stateless, which Fluid Compute requires — no
 * instance holds a map from `ref` to the command it was for.
 */
export const PersistedEntry = z.object({
  /** The client-minted id of the live relay this confirms. */
  ref: z.string(),
  command: Command,
  label: z.string(),
  logPosition: z.number(),
  /**
   * Postgres's, passed through. Descriptive only — Fluid Compute runs many
   * instances whose clocks skew, so `logPosition` is the order.
   */
  createdAt: z.string(),
});
export type PersistedEntry = z.infer<typeof PersistedEntry>;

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
   * A command the sender has already applied locally, for everyone else to
   * apply straight away. Relayed, not validated against the document — the
   * authority for whether it holds is the Server Action that writes it, and
   * this path only distributes.
   *
   * **No position.** This is the liveness half of the split settled at step
   * 2.5: the canvas needs the edit now, and the number identifying it in the
   * log does not exist until the save lands. `ref` is what ties the two
   * together — minted by the client, echoed in the `persisted` message below.
   */
  z.object({
    kind: z.literal("command"),
    ref: z.string(),
    command: Command,
    label: z.string(),
  }),
  /**
   * "Those commands of mine are durable, and here are their positions."
   *
   * Sent by the writer after its own autosave returns, which is the only moment
   * anybody knows what Postgres assigned. Batched because autosave flushes
   * `pendingHistory` — several commands can land in one transaction.
   */
  z.object({ kind: z.literal("persisted"), entries: z.array(PersistedEntry) }),
  /**
   * The whole traffic model, replaced.
   *
   * **Not a `command`, and that is the point.** The workload is not part of the
   * Design (invariant 4) — it is a pinned input to `solve()` — so it has no
   * `Command`, no log position and no inverse, which is the decision
   * `workload-panel.tsx` records and this does not reopen. What it does have is
   * a persisted column, and that is exactly why it needs to travel: two people
   * were editing one saved value and seeing different numbers until a reload.
   *
   * Whole rather than a delta, because there is nothing to rebase onto. No
   * position means no ordering, so this is last-write-wins on the wire, which
   * is what `saveDesign` already does with the column.
   */
  z.object({ kind: z.literal("workload"), workload: WorkloadSpec }),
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
 * **A live `command` carries no `logPosition` and a `persisted` one does.** That
 * is the whole of step 2.5's split: the canvas is updated by the first, and the
 * log by the second, because a position exists only once Postgres has assigned
 * it. Nothing may sort by `createdAt` — it is Postgres's, passed through, and
 * kept for display rather than for order.
 */
export const ServerMessage = z.discriminatedUnion("kind", [
  /**
   * The whole roster, sent on join and whenever it changes.
   *
   * `you` is this socket's own connection, which it otherwise has no way to
   * learn — and needs, because "held by somebody else" and "held by me" are
   * different facts and only one of them refuses an edit. Filled per socket on
   * the way out, like the redaction beside it, rather than published.
   */
  z.object({
    kind: z.literal("presence"),
    you: z.string(),
    participants: z.array(Participant),
  }),
  z.object({
    kind: z.literal("cursor"),
    connectionId: z.string(),
    at: CursorPoint.optional(),
  }),
  /**
   * Somebody's edit, to apply to the canvas now. Unlogged until the `persisted`
   * below arrives with its position — see `PersistedEntry`.
   */
  z.object({
    kind: z.literal("command"),
    connectionId: z.string(),
    ref: z.string(),
    command: Command,
    label: z.string(),
  }),
  /** The positions Postgres gave a batch of relayed commands. */
  z.object({
    kind: z.literal("persisted"),
    connectionId: z.string(),
    entries: z.array(PersistedEntry),
  }),
  /**
   * Somebody changed the traffic model. Carries `connectionId` like the rest,
   * even though nothing filters on it: a workload is published to the whole
   * channel including its sender, exactly as a command is, and the sender
   * recognising its own echo is the receiver's job.
   *
   * Liveness only — deliberately NOT buffered for a resume. There is no
   * position to resume from, and a client that reconnects past the buffer
   * refetches the design, whose row carries the workload. Replaying a stale
   * one over a fresher save would be the only way this could do harm.
   */
  z.object({
    kind: z.literal("workload"),
    connectionId: z.string(),
    workload: WorkloadSpec,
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
    /**
     * Persisted entries, never live relays: the buffer holds what is durable,
     * so a resume can only ever hand back edits that survived their save. An
     * un-persisted relay that was in flight during the gap is not replayed and
     * does not need to be — its writer will report it persisted, or it never happened.
     */
    entries: z.array(PersistedEntry),
  }),
  /**
   * This connection's role went away, or is no longer the one it joined with,
   * so the socket is about to close.
   *
   * Sent rather than just closing, because a bare close is indistinguishable
   * from a network drop and the client would spend its whole retry ladder
   * finding out — several seconds of "reconnecting" for something that will
   * never succeed. Carries no reason: whether the role was removed, downgraded
   * or the link taken private is the owner's business, not the ex-collaborator's.
   */
  z.object({ kind: z.literal("revoked") }),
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
