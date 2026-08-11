# Milestone 17 — Presence, live cursors, and one editor per node

**Scoped 2026-08-11. Not started.**

**Goal:** two people open the same `/designs/[id]` and see each other work. Cursors move,
presence says who is here, a node someone is editing is visibly taken, and a command
dispatched by one client appears on the other's board without a reload.

**Entry gate: Phases 15 and 16 must close first.** 15 makes undo a relayable command, which is
the thing this phase could not otherwise express. 16 puts the authored record in place before
simultaneous editing starts creating collisions to audit.

---

## Status

| Step                                           | State   |
| ---------------------------------------------- | ------- |
| 0. Gate — the five questions below             | open    |
| 1. The WebSocket route, and the room behind it | pending |
| 2. `src/realtime/` — the client seam           | pending |
| 3. Presence and cursors, drawn in Pixi         | pending |
| 4. Command relay                               | pending |
| 5. Node locking                                | pending |
| 6. Two-session verification                    | pending |

---

## Settled at scoping, so the gate does not reopen them

**The transport is Vercel WebSockets, and the room state is Upstash Redis.** Decided
2026-08-11 over PartyKit/Durable Objects. The reasoning both ways is worth keeping:

A Durable Object _is_ a room — a single-threaded object where a lock is just a `Map`, correct
by construction. Redis behind Vercel rebuilds that guarantee out of parts. What won it for
Vercel is that **auth stops being a problem at all**: the WS route is the same Next app, so
`auth()` and `designRoleFor` are the two calls `[id]/page.tsx` already makes, and the entire
short-lived-JWT design — a token route, `jose`, a secret shared across two deploy targets, an
expiry to tune — evaporates. One deploy target, one auth system, one vendor already in use.

Three costs accepted with it, none of them discovered later:

- **Cursor rate is now metered.** Upstash bills per command and every cursor frame is a
  `PUBLISH`. At a throttled 10Hz with two people that is roughly 72k commands per hour of
  active pointer movement. Fine at real usage; the budget is a gate question below rather
  than a surprise.
- **`maxDuration` caps the socket**, so reconnect-and-resync is step 2 work, not a step 6
  discovery. Vercel's docs describe no WebSocket exemption; the ceiling needs measuring early
  because it sets the reconnect cadence.
- **Lock release has no `onClose` guarantee.** If an instance dies, no close event fires.
  This is exactly why locks are TTL-based with refresh — the design already absorbs it, and
  that is _why_, not incidentally.

Upstash supports pub/sub, and "Redis as a message bus bridging isolated serverless functions"
is the documented pattern for the instance-isolation problem this shape has. Since Fluid
Compute is Node rather than edge, a real TCP `ioredis` subscriber is available and preferred
over SSE-over-REST.

**Undo is not a special case.** After Phase 15 it is a forward `Command`, so it relays,
locks, autosaves and renders through the same path as any edit. This phase inherits that and
must not add a second one.

**Cursors are drawn in `render/`.** `CLAUDE.md` grants one HTML-over-canvas exception and its
test is three conditions: one element, anchored to a screen point captured on hover, alive
only while hovering. N continuously-moving cursors fail all three.

**A locked node refuses through Phase 14's existing rejection path** — the `readOnly` gate
already returns without touching the document and records `readOnlyRejection` for someone else
to render. A lock is the same refusal with a narrower scope.

---

## The context fence, answered rather than deferred

`eslint.config.ts` names the impure side by exclusion, through two folder globs and two
filename conventions — `src/*/storage/**`, `src/*/interaction/**`, `src/*/store.ts`,
`src/*/cache.ts` — and its own comment says the patterning is "what stops the list rotting
into an inventory nobody trusts."

A new `src/realtime/` context holds a socket and matches none of them. Exempting the whole
folder is cheapest and gives up the guard for every future file in the context, which is the
failure mode the exclusion design exists to prevent. Adding a fifth convention erodes the
property for one context.

**Instead: the socket and the live presence/cursor/lock state live in `src/realtime/store.ts`,
and anything pointer-driven lives in `src/realtime/interaction/`.** Both already match. The
pure half — message schemas, whatever decides a lock is stale — stays fenced with no exemption
at all. Not a trick: the state this context owns _is_ a store, and the parts reading pointers
_are_ interaction.

One consequence: the fence forbids `react` inside a context, so any hook wrapping this belongs
in `components/canvas/`.

---

## Decisions to confirm at the gate

| Question                                      | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What a lock locks, and when**               | By **entity id** — node, edge or group — because the inspector edits all three and `Command` subjects are already scoped that way. An edge between two locked nodes is fine; `patchEdge` does not touch them. Acquired on **first mutation, not on selection**: this is a tool where people look far more than they edit, and selecting-to-read would block others constantly. Presence shows selection softly; the lock enforces. The race window is one command wide, which is the guarantee autosave already gives. |
| **The cursor publish budget**                 | Throttle to ~10Hz, coalesce to latest-position-wins rather than queueing frames, and publish nothing while the pointer is idle. Free under a Durable Object, metered here — so it is a number to commit to rather than tune later.                                                                                                                                                                                                                                                                                     |
| **Where a relayed command's `at` comes from** | The room stamps both the sequence and `at`. It is the only clock two clients agree on, and `now()` is already injectable on the store, so the seam exists.                                                                                                                                                                                                                                                                                                                                                             |
| **Whether a viewer joins the room**           | Yes — cursor and presence both. Seeing who is reviewing your design is most of presence's value. A viewer cannot acquire a lock, and the room rejects command messages from a viewer-role connection: defence in depth behind the Server Action that already refuses the write.                                                                                                                                                                                                                                        |
| **What happens when the socket drops**        | The board stays fully editable (invariant 6), but **presence must not lie** — hide cursors and the roster rather than leaving stale ghosts. Edits made while disconnected land through autosave under last-write-wins, which is what `saveDesign`'s own doc comment already documents.                                                                                                                                                                                                                                 |

---

## Done when

- Two browsers, two accounts, one design: cursors move live, presence shows who is in the
  room, and a command dispatched in one appears in the other without a reload.
- An undo in one client appears in the other as the ordinary command it now is, with no
  special handling anywhere in the relay.
- A node being edited by one person visibly cannot be edited by the other, and the refusal is
  the same shape a read-only refusal already is.
- An ungraceful disconnect does not leave a stuck lock.
- A viewer's session behaves as the gate decided, and a connection cannot be opened against a
  design the holder has no role on.
- Losing the socket leaves the board usable and the presence UI honest.
- `pnpm check` is green, and the two-session run is recorded here the way Phase 14's was — in
  the server log and the database, not only on screen.

## Explicitly out of scope

- **CRDT, OT, or any automatic merge.** Unchanged. A lock is how two people avoid colliding;
  reconciling a collision that happened anyway is not being built.
- **Offline editing and replay.** A dropped socket degrades to single-player. Queueing local
  commands for later replay is a different feature with a different failure mode.
- **Comments, mentions, anything chat-shaped.** Presence is who is here, not a channel.
- **Team accounts and billing.** Still unscheduled.
- **The two items Phase 14 left open** — the viewer's replica stepper and role-change-by-
  re-invite. Both are UI decisions with no realtime content.
