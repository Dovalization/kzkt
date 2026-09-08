# Phase 17 — Presence, live cursors, and one editor per node

**Scoped 2026-08-11. Closed 2026-08-14 — gate settled 2026-08-12.**

**Goal:** two people open the same `/designs/[id]` and see each other work. Cursors move,
presence says who is here, a node someone is editing is visibly taken, and a command
dispatched by one client appears on the other's board without a reload.

**Entry gate: Phases 15 and 16 must close first.** 15 makes undo a relayable command, which is
the thing this phase could not otherwise express. 16 puts the authored record in place before
simultaneous editing starts creating collisions to audit.

---

## Status

| Step                                                  | State   |
| ----------------------------------------------------- | ------- |
| 0. Gate — the five questions below                    | settled |
| 1. The WebSocket route, and the Redis state behind it | done    |
| 2. `src/realtime/` — the client seam                  | done    |
| 2.5 Three decisions the client seam forced            | settled |
| 3. Presence and cursors, rendered in Pixi             | done    |
| 4. Command relay                                      | done    |
| 5. Node locking — the lock IS the selection           | done    |
| 5.5 A node context menu                               | done    |
| 6. Two-session verification                           | done    |
| 7. The resume paths, over a real socket               | done    |
| 8. A viewer's session, and a refusal with no role     | done    |
| 9. The denied claim, and the relay it had beaten      | done    |
| 10. Who may write the row, and for how long           | done    |
| 11. Losing the socket, and noticing                   | done    |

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

**A denied lock rolls back by applying the inverse, not by restoring a snapshot.** Locks are
acquired on first mutation, so the alternative is stalling the first keystroke on a Redis
round trip — visible, and paid on every edit to buy safety in the rare case. Instead the
client applies locally, requests the lock, and on denial applies the command's inverse. The
command was never relayed, so nobody else saw it. This works only because Phase 15 makes
every command invertible; before it, the rollback would have needed a mechanism of its own,
which is a concrete example of why 15 is an entry gate rather than a preference.

---

## The message layer, because there is no room to hold it

A Durable Object would have carried most of this implicitly — one object, one inbox, one
counter, one membership list. Choosing Vercel plus Redis means each of those becomes a thing
to design rather than a thing to inherit. That is the real cost of the transport decision,
and it is cheaper to write down now than to discover in step 4.

**One channel per design, carrying a discriminated union.** `design:{id}`, with every message
tagged by kind — `cursor`, `presence`, `command`, `lock`. Not a channel per kind: a connection
needs all four anyway, so N channels means N subscriptions per client and N times the
subscribe cost, for a separation nothing benefits from. A discriminant is also how this
codebase already models "several shapes, one slot" — `Command.op`, `ParamSpec.kind`,
`Fix.valueFrom.kind` — so the message schema should be a Zod discriminated union parsed on
arrival, like every other thing crossing a boundary.

**Reconnect fetches a delta, not the document.** `maxDuration` caps the socket, so reconnects
are routine rather than exceptional — a client that reloaded the whole design every few
minutes would be both slow and a good way to lose in-flight local edits. Keep a capped list of
recent commands per design (`LPUSH` then `LTRIM` to a fixed length); a reconnecting client
sends its last-seen `logPosition` and receives everything after it.

**And state the fallback, because a bounded buffer has one.** If the client's `logPosition` is older
than the oldest entry still in the list, the delta cannot be served and it must reload the
design in full. That path has to exist and be tested, not left as the case nobody hit locally.
The list length is therefore a real parameter — long enough that a normal reconnect is always
a delta, short enough to bound memory — and it should be chosen against measured
`maxDuration` behaviour in step 1 rather than guessed here.

**Cost accounting, since Upstash bills per command.** A relayed command now costs ~~`INCR` +~~
`LPUSH` + `LTRIM` + `PUBLISH` — the `INCR` is gone, since step 2.5 moved allocation to
Postgres. Commands are orders of magnitude rarer than cursor frames, so
this is not the budget risk — the 10Hz cursor stream still is — but the four should be issued
as one pipeline or Lua script rather than four round trips, for latency as much as for price.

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

## Step 0 — settled 2026-08-12

Three of the five below were taken as proposed. Two changed, and two assumptions the proposals
rested on turned out to be wrong.

| Question                                   | Decision                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| What a lock locks, and when                | **As proposed** — by entity id, acquired on first mutation.                                                   |
| The cursor publish budget                  | **Changed: 5Hz plus client-side interpolation**, not 10Hz raw.                                                |
| Where a relayed command's order comes from | ~~**As proposed** — `INCR`.~~ **Reversed at step 2.5 — Postgres allocates.** `createdAt` is descriptive only. |
| Whether a viewer joins the room            | **Narrowed: yes, but names follow Phase 16's disclosure rule.**                                               |
| What happens when the socket drops         | **As proposed** — board editable, presence honest.                                                            |

### Cursor budget — 5Hz, and interpolate

Halves the metered cost of the thing that dominates it: roughly 36k commands per hour for a
pair of continuously-moving pointers rather than 72k, and less again at any real duty cycle.

It is not only cheaper. Interpolating between received positions in the Pixi layer also
absorbs network jitter, which a raw stream renders as stutter however fast it is published —
so 5Hz interpolated generally reads smoother than 10Hz raw, for about fifteen lines. The cost
to know about: interpolation always renders slightly in the past, so if it ever feels laggy
the fix is to raise the rate, not to add more smoothing.

### Viewers — present, but named only to editors

Taken as proposed except for whose name travels. A viewer gets a cursor and a presence entry,
because seeing who is reviewing a design is most of what presence is for. **Name and avatar go
only to editors and the owner**, exactly as `listHistory`'s authorship does; below that, a
person shows as an anonymous cursor.

One rule across the app rather than two, and the case that forces it is the same one Phase 16
found: `visibility: "public"` means anyone with the link is in the room, and the proposal as
written would have broadcast the identity of everyone who opened it to everyone else who had.

### A third, found in step 1: the upgrade does not run locally

`experimental_upgradeWebSocket` reads `ctx.upgradeWebSocket` off a context the
**Vercel runtime** injects and throws without one — read in the package source,
not inferred. `next dev` does not provide one, and `vercel dev` shells out to
`next dev`, so neither can open a socket. Left alone, every remaining step of
this phase would have been verifiable only on a preview deployment, and the
two-session Done-when criterion not at all without one.

Resolved with a dev-only server, `scripts/dev-realtime.ts`, chosen over
developing against previews and over changing the transport. **Only the upgrade
is duplicated.** Presence, ordering, relay, locks and redaction live in
`realtime/storage/session.ts`, and the role comes from `participantFor` — the
same function the route calls, which is the one thing that must not differ,
since a local server with its own permission model would let you test something
nobody deploys.

It cost one thing the transport choice was supposed to avoid: the dev server
reads the session cookie itself, with Auth.js's own `decode`, because
`currentUser()` needs a Next request context. Ten lines, dev-only, and the
production path still has the property the transport was chosen for.

The whole room was then verified over real sockets locally — two authenticated
connections, presence with roles, cursor relay with own-echo suppressed, a
command relayed at a `logPosition` continuing from Postgres's tip, a lock
granted to one and refused to the other, and the roster shrinking on leave. Plus
the gate's own decisions: a viewer sees no names, their command is dropped, and
their cursor is relayed.

### Two assumptions the scoping got wrong

**`maxDuration` is configurable far past the default.** The scoping treated the socket ceiling
as a hard, short cap — "reconnect-and-resync is step 2 work, not a step 6 discovery" — on the
basis that Vercel documents no WebSocket exemption. True, but the App Router's own duration
example is `export const maxDuration = 1800`, thirty minutes. Reconnect is therefore a rare
event rather than a routine one, which makes the recent-command buffer smaller and less
load-bearing than the message-layer section assumes. It does not remove the fallback path —
that still has to exist and be tested — it changes how often it is reached. Step 1 measures the
real behaviour before the buffer length is chosen, as already required.

**Corrected again on the first production deploy (2026-08-18): the scoping was right the
first time.** `maxDuration` is configurable past the default, but not past the PLAN — Hobby
caps it at 300 seconds, and Vercel refuses the build rather than clamping: "Serverless
Functions must have a maxDuration between 1 and 300 for plan hobby". Every production deploy
had been failing on it, after a clean build, at the "Deploying outputs" step. The route is
five minutes now, so reconnect is routine and the recent-command buffer is load-bearing
exactly as the original scoping assumed. Nothing else changed, because the fallback path was
built and tested regardless. A paid plan lifts the ceiling; it is billing, not design.

**The API is `experimental_upgradeWebSocket`** from `@vercel/functions`, which needs the `ws`
package present. It is an ordinary route handler returning the upgrade, which is exactly the
shape the auth argument for choosing Vercel assumed — so that argument survives contact with
the actual API rather than merely sounding right.

---

## Step 2.5 — settled 2026-08-12

Three decisions the client seam forced, taken before step 3 rather than discovered inside
step 4. Two came out of reviewing what step 2 had actually built; the third reverses a step-0
row.

| Question                           | Decision                                                      |
| ---------------------------------- | ------------------------------------------------------------- |
| Who allocates `logPosition`        | **Reversed: Postgres, not Redis.** The relay is split in two. |
| How `heldLocks` reads the room     | **Changed: one hash with logical expiry**, not `SCAN MATCH`.  |
| Whether `room:{id}:seq` gets a TTL | **Dissolved** — the key stops existing.                       |

### The relay splits into liveness and ordering

**What forced the re-ask.** `dispatch` fires at pointer rate during a drag —
`viewport-controls.ts` calls it from `onPointerMove`, and coalescing rewrites the last history
entry in place, reusing its `logPosition`. So a command is not a log entry, and dispatch is not
1:1 with anything relayable. That rules out round-tripping each command before applying it, and
it rules out relaying per dispatch, which would put ~120Hz of full command payloads on a socket
whose cursor budget is 5Hz.

**The decision.** A relayed command carries a client-generated ref and **no position**. Peers
apply it to `design` immediately, for a canvas that tracks a drag in real time, and hold the ref
as unconfirmed. When the writer's autosave lands, Postgres assigns the position inside the same
transaction as the design write — `appendHistory`, unchanged — and the writer relays
`{ ref, logPosition }`. Peers then file the held command into `history` at that position.

**Why Postgres and not Redis**, which is the part that looks backwards. `logPosition` is a durable
column under `@@unique([designId, logPosition])`, and `room.ts` opens by declaring that nothing in
it is durable and every key expires. An allocator for a durable column cannot live in a store that
is allowed to vanish — which is exactly the job `seedSequence` was doing, re-reading Postgres's tip
on every join and writing it back into Redis. It is a synchronisation between two allocators and
it exists only because there are two.

`INCR` also allocates _before_ the write, so a failed save burns a position and leaves a hole or a
contested slot; `max + 1` inside the transaction decides the number and the row together. And the
unique constraint has the final say either way, so Redis-as-allocator never prevented a collision —
it moved the discovery to write time and made the relay distribute a promise Postgres might refuse
rather than a fact it had already accepted.

The latency Redis was buying turns out to be on nothing anybody waits for. The canvas is updated by
the live relay, which carries no position; the position is only ever needed by the log. **Liveness
and ordering have different deadlines**, and conflating them is the only reason a second allocator
looked necessary.

**Rejected, and why.** _Relay after save_ (nothing on the wire until durable) is much the least
code and deletes the same things, but every edit lands on the other screen ~650ms late — 500ms of
autosave debounce plus the action round trip — so a dragged node sits still and then teleports.
_Live relay with no reconciliation_ costs nothing beyond the throttle and feels identical, but a
peer's command never enters `history`, so two people editing for an hour see different history
panels the whole time, which gives back most of what Phase 16 built. _Redis allocating with the
sender reconciling on its own echo_ was retired outright: it feels the same as the chosen design and
adds an ordering hazard, since a local entry can be assigned a position below one already applied,
and `designAt` slices a dense array that undo, redo and revert all depend on.

**What this deletes:** `seedSequence`, `nextLogPosition`, `room:{id}:seq`, and the obligation
recorded on `seedSequence` that `appendHistory` stop computing `max + 1`. It keeps computing it.

**The cost to carry into step 4.** With two writers, `expectedTip` conflicts stop being an edge
case: if two people save inside the same ~650ms window, one gets `"stale"` and has to refetch and
retry. The confirm message keeps a client's tip fresh enough that this is rare rather than
constant, but the retry path has never been exercised in anger and step 4 has to make it real.

### Locks become one hash, pruned on read

`heldLocks` used `SCAN ... MATCH`, whose cost is proportional to every key in the database rather
than to the matching ones — MATCH filters after iterating — and it runs on every join and every
acquire or release, then broadcasts. Step 5 is what makes that hot.

Replaced by a single `room:{id}:locks` hash holding `connectionId:expiresAtMs` per entity, with
acquire, refresh and release as Lua compare-and-act on that one key, and the whole map read with
one `HGETALL` pruned on read. Same shape presence already uses for the same reason, and it removes
the dual-write risk a separate index would have introduced. Expiry becomes logical rather than a
Redis TTL, which costs nothing: no one reads these keys except through this module.

### The sequence key's TTL dissolved

Asked as a real question — `room:{id}:seq` was the one key with no expiry in a file whose header
says everything expires — and answered with a 24h TTL refreshed in `relayCommand`'s existing
pipeline. The relay decision then removed the key. Recorded because the reasoning still applies to
any counter that lands here later: a counter that can lapse can restart, and a restarted counter
collides.

---

## Step 3 — presence and cursors, 2026-08-12

Five things were decided or found here; the phase doc carries them because none is visible
from the code alone.

**A cursor's colour cannot be separated from `STATUS_COLOUR` by hue, so it is not.** The
status ramp already occupies green, amber, orange, red and violet — most of the warm space —
and what is left after excluding it is the cyans, which is what the grid and every edge
already are. `CURSOR_COLOURS` is five hues chosen for mutual distinction only. What separates
a cursor from a status is that it MOVES, sits where no node is, and carries a name chip; hue
only has to tell one person from another. Five rather than six because a sixth that is nearly
a fifth is worse than wrapping, and past five the chip disambiguates — except for viewers,
who are told nobody's name and are therefore relying on colour alone.

**The interpolation state lives in `render/`.** It is the only thing in that context held
across frames besides the pooled display objects, and it takes the same licence `elapsed`
already does: a tween is not an opinion about what to draw, it is the mechanics of drawing
something decided upstream. The alternative is pushing an interpolated position per frame from
`board.tsx`, which needs a second `requestAnimationFrame` loop beside the one that exists.

**Cursors are the first thing that animates on a paused board.** Editing runs render-on-demand
with the ticker stopped, so `renderCursors` returns whether any cursor is still travelling and
the loop re-arms on it — the same slot `isAnimating` occupies, which is why the removed card
tween is the closest precedent. The tween is driven by wall-clock `timestamp`, never `elapsed`:
`elapsed` advances only while the simulation runs, and a remote pointer that froze whenever
traffic stopped would be wrong most of the time somebody is watching you work.

**The roster is one row per CONNECTION, not per person.** Two tabs are two rows, matching the
two cursors they unavoidably produce. Collapsing them would leave a roster of three beside
four pointers and force a choice about which of two colours stands for the person. It also
subscribes to `participants` alone — cursors arrive at 5Hz per person and live in the same
store, so a wider selector would re-render the header at pointer rate to show a list that did
not change. `board.tsx` never routes cursors through React at all for the same reason.

**`src/realtime/` was never added to the ESLint fence.** The context arrived in step 1 and went
two commits unfenced, so `message.ts` claimed in its own header to be "fenced with nothing
granted at all" while nothing enforced it — exactly the rot the fence's own comment says
adding contexts one at a time is meant to prevent. Closed here, and checked with a deliberate
violation. The impure side needed no new entry: `storage/`, `interaction/` and `store.ts`
already match.

---

## Step 4 — the command relay, 2026-08-12

Three decisions taken before wiring, plus one naming call.

**The relay is throttled leading-edge + 5Hz + trailing, per `ref`.** `dispatch` fires at pointer
rate during a drag, so an unthrottled relay would put ~120Hz of full command payloads on a
socket whose cursor budget is 5Hz. Leading edge keeps a discrete edit — a stepper click, an
insertion — at one publish and no added latency; the 5Hz middle lets a peer's node track a drag;
the trailing frame guarantees the final position always lands. Same 200ms constant as
`CURSOR_INTERVAL_MS`, so the two rates are one number rather than two. The cheaper option —
leading and trailing only, letting the visible cursor carry the liveness and the node snap on
release — was real and was declined: about five times cheaper per drag, but it gives back part
of what choosing a live relay over a save-first one was for.

**A stale save fetches and rebases rather than reloading.** `expectedTip` conflicts stop being
an edge case with two writers, so the recovery path has to be good. It fetches the entries since
`persistedThrough`, runs them through `confirmRemote` — which already renumbers local work to
make room, because that is what it was built for — and retries. Camera, selection and unsaved
edits all survive. A full re-seed is the fallback for a gap too old to serve, and `mustReload`
uses the same fallback, which is also what closes the hole where `router.refresh()` handed
`DesignProvider` new props that its `useState` initialiser ignored. Remounting the provider with
a `key` was rejected: it takes the camera, the selection and the Pixi application with it, which
is a heavy answer to "you missed two commands".

**`createdAt` comes from Postgres, so `saveDesign` returns its rows.** The client's own clock was
available for free and would have needed no signature change, but then a peer's live history
panel shows the sender's time and a reloaded one shows Postgres's — the same edit displaying two
times. One source, even for a field documented as display-only, because two sources for a
timestamp is how somebody eventually sorts by it and finds the orders disagree.

**`commit` is called `persisted`.** The relay's vocabulary was clashing with git's in a codebase
whose commit messages and docs are dense with the other meaning. `persisted` is the word this
codebase already uses for exactly this state — `persistedThrough`, `markPersisted`, and
`pendingHistory` defined as what sits above it.

---

## Step 5 — locking, 2026-08-12

Three decisions before building, and one piece deliberately pushed out.

**What a command claims is not what it dirties, and `DirtySet` was the wrong key.** It is
already computed and already guaranteed to agree with the reducer, which is exactly what makes
it tempting — but it includes what a command touches INDIRECTLY. Dragging a node dirties the
edges hanging off it, so locking by dirtiness would make those unavailable to everyone else for
fifteen seconds over an edit that never named them. `claimedNodesOf` is the narrower question.

It is node-scoped, because the phase is one editor per NODE. An edge or group command claims
nothing, so two people can still collide there — accepted rather than hidden: that collision is
visible in the history and neither edit is lost, where a wrong lock is silent and blocks work.

**A held node is shown by tinting its HEADER BAND, not its outline.** The obvious answer —
colour the border in the holder's cursor colour — is unavailable: the outline is already the
status colour, so a held-and-saturated node would have to choose which fact to tell. The header
band is the only free region on a 192×120 face that already carries a meter, five numbers and a
badge row; `node-geometry` describes it as "the one part of a node that never changes", which is
exactly what makes it available. Tinted in the holder's colour with their initials at its right —
colour already means "this person" for cursors, chips and avatars, so attribution needs no
explanation, and the initials cover the case where two people in a room share one of five hues.

Rejected: a padlock in the badge row, because that row means how bad the node is and a lock means
who is typing; and a bar down the left edge, because it adds a fifth structural element to a card
the design has trimmed twice.

**Claiming is implicit, with an explicit override to follow.** Editing a node claims it, as the
gate settled — anything else puts a step in front of every edit, which is the
"configure this before continuing" shape the Do-not list forbids. What the gate did not consider
is that there is no way to say "I am about to work here" before touching anything, and no way to
hand a node back without waiting out the TTL. Both are context-menu items, both are purely
additive, and neither blocks the implicit half.

**The context menu is step 5.5, not step 5.** It is a product surface in its own right — Lock,
Release, Group, Ungroup, Duplicate, Delete — and designing it around the one item locking needs
would shape it wrong for six. Group and ungroup are nearly free, since `setGroup` and
`removeGroup` already exist behind Cmd/Ctrl+G from Phase 6; **`duplicate` is the only genuinely
new work**, needing a Command with an inverse and coalescing semantics, which is Phase 15
territory and has nothing to do with collaboration. Keeping it out also keeps step 6's two-session
verification pointed at one feature.

**The holder is shown by initials in Pixi, and a photo is scoped rather than built.** An
avatar above the card was proposed and is the right idea — a face says who far better than a
tinted band — but rendering a real photo means either a texture pipeline in `render/` or a DOM
layer over the canvas, and the DOM route fails the overlay test on all three conditions: N
elements rather than one, anchored to a WORLD position rather than a screen point, and alive
across camera moves rather than only while hovering. It is exactly the overlay that was built
and removed.

One thing about it is genuinely different, and worth recording so the question can be reopened
honestly: the dead overlay was one element per NODE, and this is one per EDITOR — capped by how
many people are in a room, so two or three rather than dozens. The re-render cost is also
avoidable by writing `transform` through a ref inside the board's existing frame, which never
touches React state. But `BoardView` exposes no per-frame callback, and adding one is a
back-channel out of a context defined as never asking. So: initials now, which is already the
roster's own fallback and therefore agrees with it by construction, and if photos are wanted the
route is Pixi textures with a fallback to initials — inside the renderer, no rule to amend.

**And the marker is shown only to other people.** `locks.get(nodeId) !== selfConnectionId` is the
same test the dispatch gate uses, so you never see yourself holding a node — matching the roster
excluding you and the server dropping your own cursor echo.

**The lock IS the selection.** Selecting a node claims it; deselecting releases it. This
supersedes the gate's "acquired on first mutation, released by TTL", and it arrived by
correction after the first two-session run — enforcement had gone into `dispatch`, so you could
click somebody else's node, select it, open the inspector, and only meet the refusal when you
changed something.

Collapsing the two answers three questions that were open separately, which is the argument for
it. **The holder needs no indicator of their own** — their selection is it, which is what
"I don't see it selected in Guilherme's window" was really pointing at. **There is no
idle-lapse question**: you hold a node exactly as long as you have it selected, so a lease does
not have to guess whether you wandered off. And **a held node being unselectable stops being a
second rule** — it falls out, because selecting is claiming and two people cannot claim the
same thing.

The TTL survives as what it always should have been: the dead-client safety net, refreshed
server-side while the connection lives, not an idle timer.

### Step 5b — building it

The claim left `dispatch` entirely and went to selection, which lives in `board/interaction/`
and knew nothing about locks. Selection — until now purely per-viewer local state — became
partly shared and, for the first time, REFUSABLE. What that took:

**`InteractionState` gained `locks` and `selfConnectionId`**, pushed in by `RealtimeProvider`
exactly as they already were into the design store. Two readers of one fact, because a lock
now decides two different things: the document refuses an EDIT to a held node, and the board
refuses to SELECT one. Neither store reaches for the other.

**The gate is `setSelection` itself**, so every path that sets a selection — a click, a
marquee, a finding, an inspector link — is covered by one function rather than by four
remembering to check. Fail-closed: a new caller is gated by default.

**`RealtimeProvider` moved inside `InteractionProvider`.** It reconciles both stores now, so
it can no longer sit between them. The nesting in `canvas-providers.tsx` is the dependency
graph, and this is the graph changing rather than a reshuffle.

**`dispatch` keeps refusing and stops claiming**, which is the whole of "supersedes". The
`claims` queue on the design store is gone. The gate stays as enforcement of last resort, and
what still reaches it is narrow: a replica stepper under the pointer, a rule's fix touching a
node elsewhere on the board, and the round trip between selecting and being told no.

**`readOnlyRejection` became `rejection`, with a `reason`.** The name had started to lie —
it carried lock refusals too — and the two read differently to whoever hit one: a read-only
design is never going to accept your edit, a held node will as soon as its holder moves on.
It carries `holderConnectionId` rather than a name, because identity belongs to the room and
not to the document.

This also fixed something already shipped and broken: `DesignProvider`'s toast effect is
guarded by `if (!readOnly) return`, so a lock refusal on an ordinary editable design produced
a console warning and nothing on screen.

And the consequences, as settled:

- **The toast is not an HTML-over-canvas exception after all.** This was scoped as the third
  one, needing to earn it the way the two tooltips did. It does not need to: a toast is frame
  furniture in the corner, not a mark anchored to a board position, so the shadcn `toast`
  already in use for read-only refusals and share errors covers it with nothing new. The
  overlay test is not engaged, because nothing is over the canvas.
- **It names the holder, and degrades.** `RealtimeProvider` renders that arm rather than
  `DesignProvider`, because naming a connection needs `participants` and the room is a layer
  further in. `null` arrives two ways that read identically on purpose — a viewer is told
  nobody's identity (`visibleTo`), and a connection can be gone by the time the toast asks.
  Neither is worth distinguishing to whoever just clicked.
- **The two arms differ by one line.** A refused selection gets a title alone: nothing was
  attempted and nothing was lost. A refused dispatch adds "Your change wasn't applied",
  because an edit really was dropped.
- **A marquee skips held nodes quietly.** `setSelection` would say so, which is right for a
  click and wrong for a rectangle dragged over a busy board, so the marquee filters with
  `withoutHeldNodes` first and leaves the gate nothing to announce.
- **A click on a held node arms no drag.** Found while building: the gate drops the node from
  the selection, but `clickOutcome` was still returning a `move` gesture naming it, so a drag
  would dispatch a refusal per frame and stack a toast per frame with it. The decision belongs
  in `click-target.ts` — that module exists because deciding an outcome has no side effects
  and only setting one does — so it takes the held set and returns no gesture. **One held
  member and a whole group stays put**, too: dragging the rest would take a group's shape
  apart to honour a lock. Selecting the group still works, since it is the nodes that are
  held and renaming touches none of them.
- **A reconnect re-asks for what is selected.** Selection drives claims by CHANGING, and on a
  fresh socket it has not — you clicked a node before the room was up, or you dropped and came
  back still holding one on screen. Nothing else would ever ask for those, and a selection
  that quietly holds nothing is the silent-lock failure this model exists to remove.
- **A lock arriving for something already selected takes it back, and says so.** Not the
  ordinary case — you hold what you have selected — but a reconnect drops every lock this
  client had, and whoever asked next was granted one while this client still showed it.
  Announced rather than dropped in silence: a selection that disappears on its own needs the
  sentence that explains it.
- **The inspector is unreachable for a held node, accepted.** It is selection-driven, so a
  node somebody is editing is unreadable as well as unwritable. That is a real cost and the
  mitigation is thin — the 192×120 face carries its own figures, and the hover tooltips work
  — but the alternative is a selection that means two different things depending on who holds
  what, and the node comes back the moment its holder clicks elsewhere.
- **A node can no longer become held while you have it selected**, which is the one thing this
  model makes impossible rather than merely awkward — a pleasant consequence, since the
  alternative was choosing between dropping a selection under someone's hand and leaving a
  selection that silently stopped working.

Cmd/Ctrl+G needed nothing: it acts on a selection, and a held node cannot be in one.

`tests/selection-locks.test.ts` is new, and is the first test the interaction store has ever
had — the rule deciding whether two people can edit one node should not need a browser.

### Found while verifying: the traffic model was shared and did not travel

Changing the read/write split or a workload segment reached nobody until a reload. The
workload is **persisted** — same row, same autosave — so two people were editing one saved
value, seeing different numbers, and resolving it last-write-wins without either knowing.

It never travelled because the relay carries `Command`s and the workload deliberately is not
one: it is not part of the Design (invariant 4), so it has no position, no inverse and no
place in the log. That decision stands. What it gets is **its own message kind**, sent whole,
last-write-wins on the wire — which is exactly what the column already does. Liveness only,
not buffered for a resume: there is no position to replay it in order with, and a client that
reconnects past the buffer refetches the design, whose row carries it.

**The traffic SLIDER is untouched and stays per-viewer.** Turning it up asks a question about
a design rather than changing one — the same argument that keeps the camera out of the
document. The two live in one popover and read as one feature, which is exactly why the split
is worth writing down: one of them is a shared fact and the other is a question you are
asking.

Three things it needed beyond the message, each a consequence of the shape rather than of the
feature:

- **`applyRemoteWorkload`**, because `setWorkload` refuses a viewer — and a viewer watching
  the traffic model change did not change it. Routing a remote change through the gated setter
  would put a permission toast in front of somebody who did nothing. The same split as
  `applyRemotePreview` against `dispatch`.
- **The relay's throttle, extracted rather than reimplemented.** The read/write split is a
  range input, so dragging it fires at pointer rate for the same reason a node drag does. One
  throttle now serves both, keyed by a command's `ref` or by a reserved workload key that
  cannot collide with one, since refs are UUIDs.
- **Echo suppression**, which is what stops a loop: adopting a workload moves the document,
  the seam re-offers it, and it has to be recognised as the value already on the wire. A test
  caught the subtlety — recording the send clock on RECEIPT made the next local change wait
  out a throttle window it never earned, so a receive records the payload and not the time.

One operational note that cost a false negative here: **`pnpm dev:realtime` has no watch
mode.** It was still running pre-change code and dropping the new kind as unparseable, which
looks exactly like a relay that does not work. Restart it after touching `src/realtime/`.

---

## Decisions as proposed at scoping, kept for the reasoning

| Question                                       | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What a lock locks, and when**                | By **entity id** — node, edge or group — because the inspector edits all three and `Command` subjects are already scoped that way. An edge between two locked nodes is fine; `patchEdge` does not touch them. Acquired on **first mutation, not on selection**: this is a tool where people look far more than they edit, and selecting-to-read would block others constantly. Presence shows selection softly; the lock enforces. The race window is one command wide, which is the guarantee autosave already gives.                                                        |
| **The cursor publish budget**                  | Throttle to ~10Hz, coalesce to latest-position-wins rather than queueing frames, and publish nothing while the pointer is idle. Free under a Durable Object, metered here — so it is a number to commit to rather than tune later.                                                                                                                                                                                                                                                                                                                                            |
| **Where a relayed command's order comes from** | `logPosition` from a Redis `INCR` on a per-design key. There is no room process to hold a counter, so the only total order two clients can agree on is one an atomic operation hands out. `createdAt` is stamped by whichever function instance handles the message and is **descriptive only** — Fluid Compute runs many instances, their clocks can skew, and nothing may ever sort by it. Order is `logPosition`; `createdAt` is for display. An earlier draft of this doc said "the room stamps both", which was left over from the PartyKit design and is not true here. |
| **Whether a viewer joins the room**            | Yes — cursor and presence both. Seeing who is reviewing your design is most of presence's value. A viewer cannot acquire a lock, and the room rejects command messages from a viewer-role connection: defence in depth behind the Server Action that already refuses the write.                                                                                                                                                                                                                                                                                               |
| **What happens when the socket drops**         | The board stays fully editable (invariant 6), but **presence must not lie** — hide cursors and the roster rather than leaving stale ghosts. Edits made while disconnected land through autosave under last-write-wins, which is what `saveDesign`'s own doc comment already documents.                                                                                                                                                                                                                                                                                        |

---

## Step 6 — the two-session run, 2026-08-13

Recorded the way Phase 14's was: in the server log and the database, not only on screen.
Two accounts on one design — Guilherme (owner) on `localhost:3000`, Bob Mercer (editor) on
`127.0.0.1:3000`, which is what `allowedDevOrigins` and the hostname-from-the-page rule in
`roomUrl` exist for.

**It found three bugs that 1288 unit tests did not**, and that is the finding worth keeping.
All three were in the seams between parts that each had their own passing tests.

### Verified

| Claim                                  | Evidence                                                                                                    |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A command relays and is confirmed      | Guilherme dispatched `scaled to 11`; Bob reached `replicas: 11`, `pendingRemote: 0`, `persistedThrough: 41` |
| Selecting claims, deselecting releases | Bob selected → Redis `locks` held `9ec7f77d… → 14e0f399…:1786588205596`; deselect emptied the hash          |
| A held node refuses selection, by name | Guilherme's click left the selection empty and raised **"Bob Mercer is editing this"**                      |
| A held node refuses a dispatch too     | Replica stepper: **"Bob Mercer is editing this / Your change wasn't applied"**, `replicas` unchanged at 77  |
| An undo relays as an ordinary command  | Position 44 `undid scaled to 33` reached Bob live, then landed in his log at the same position              |
| Order is `logPosition`                 | Both clients' logs read `43 scaled to 33`, `44 undid scaled to 33`, `45 scaled to 55` — matching Postgres   |
| The traffic model relays               | `rps` 4242 and 1111 propagated both ways and settled, with no ping-pong                                     |
| A disconnect leaves no stuck lock      | Closing Bob's tab emptied the Redis lock hash and cleared Guilherme's view within a second                  |
| Presence drains on close               | With the last tab closed, `presence` and `participants` both reach 0 and stay there                         |

### What it broke, in the order it broke

**An undo reached nobody.** Applied locally, written to Postgres, never relayed —
`reverseTopOf` minted no ref, and both `pendingRelay` and `persistedPatch` find an entry BY
its ref. Autosave was unaffected, because `pendingHistory` needs none, which is why the
database was right the whole time and only the other screen was wrong. **Position 42 of the
test design is one of these**: `undid scaled to 11`, written and never relayed.

**`router.refresh()` recovered nothing.** The store is built once from the `scene` prop and
ignored a fresh one, so both recovery paths — the resume gap and the stale save — fetched the
right document and went on displaying the stale one. `reseed` was the other half, written and
never called. Wiring it up also surfaced that it set `base` to the incoming design rather than
the seed's, which would have made `designAt` replay from the wrong end.

**A closed tab kept heartbeating.** Two sessions stayed in the roster indefinitely, writing a
heartbeat every ten seconds after their tabs were gone. The presence TTL could not collect
them because it is pushed out by that same heartbeat — the ghost kept resetting the thing meant
to collect it. Noticed as "three Guilhermes in Bob's screen", which is the kind of thing only a
person watching a real screen reports.

### Still owed

- ~~The resume paths, both of them, over a real socket.~~ **Done, and they were broken.**
  See below.
- ~~A viewer's session over a real socket, and a connection refused with no role.~~ **Done.**
  See below.
- ~~**The denial-after-optimistic-apply rollback**, still unreproduced. It needs two clients
  racing for one node inside a single Redis round trip, which is not something hands can do.~~
  **Done, and the second half of the condition was false.** Reproduced by driving the stores
  from the console rather than by racing hands — see step 9. The rollback was already
  correct; the relay had beaten it out of the door.
- ~~A test for `openSession`.~~ **Done** — `tests/session.test.ts`, 31 cases over a fake
  socket, `room` stubbed. The seam is the one the module already drew: `room` is storage
  primitives, covered against real Redis in `tests/db/room.db.test.ts`, and this is the
  POLICY over them — who is told what, which frames are refused, what a close lets go of.

  Every case was checked by reintroducing the bug it claims to guard, one at a time: the
  ghost, the viewer gate, presence redaction, the send-after-close guard, releasing locks on
  close, the empty-batch skip, dropping a client's own cursor echo, and not recording a lock
  that was denied. Eight mutations, eight failures.

  Two things worth keeping from writing it. The fake socket re-parses every frame with
  `parseServerMessage`, so a session that sends something the schema rejects fails the test
  that sent it rather than passing quietly. And frames going the other way are built through
  a `clientFrame(message: ClientMessage)` helper rather than a bare `JSON.stringify` — a
  viewer-gate case was passing **vacuously** because its `workload` payload did not match
  `WorkloadSpec`, so `parseClientMessage` dropped it and the gate under test never ran. It
  was caught only because the mutation battery failed to break it. Typing the parameter
  moves that check to compile time and closes the class rather than the instance.

Housekeeping: dev Redis held two orphan `room:{id}:seq` keys with no TTL and no code
referencing them — left by step 2.5 deleting the sequence. Deleted. Nothing writes them, so
they cannot come back.

---

## Found while verifying the context menu — the renderer had no per-node z-order

Not presence work, and recorded here because this is where it was found: duplicating a node
puts a copy 40 units off the original, which is the first time two cards reliably overlap.
The copy's card drew over the original, and the original's TEXT drew over the copy's card.

The cause was one layer per KIND of mark rather than one per node. `board-view` held a
`nodes` Graphics carrying every card, an `icons` container carrying every glyph and a
`labels` container carrying every word, drawn in that order — so the pass structure was "all
cards, then all icons, then all text", and z-order inside a Pixi container is child order.
Whichever node's text happened to be added first won against every card behind it.

**Each node now owns a `Container`** — `NodeStage` in `graph-layer.ts`, holding that node's
card `Graphics` at child zero and its icons and labels above it. `renderIcons` and
`renderLabels` take a `containerFor(subjectId)` lookup instead of one shared container, which
is also what let the edge badges keep a shared layer of their own: an edge's glyph is not a
node's, and it moved DOWN to sit beside the discs `renderEdges` draws, where it was floating
over cards whose disc was hidden behind them.

Two things fell out of the restructure, both worth keeping:

- **Eviction stopped needing its parent.** Pixi v8's `destroy()` calls `removeFromParent()`
  itself, so the three pools can evict in any order without one of them reaching into a
  container another has already destroyed. The `removeChild` beside each `destroy` is gone.
- **Per-node dirty redraw is now expressible.** Every card used to share one `Graphics`, so
  one changed node meant rebuilding the geometry for all of them. Nothing exploits that yet.

Cost was measured after the fact rather than gated on, deliberately: the alternative was
scoping a benchmark before a fix for a visible bug.

## Layers, and why they are layout

The overlap fix makes paint order correct; it does not make it CHOOSABLE. Two overlapping
cards still resolve by document order, which is not something a user can address. So the
context menu grew **Bring to Front** and **Send to Back**, and `LayoutHint` grew `layer`.

Three decisions in that, none of them obvious:

**It is layout, not semantics.** Invariant 5 bans z-order from the semantic model by name.
`layer` is in the sidecar beside `x` and `y`, so deleting `layout` drops every node to layer
zero and leaves a valid, simulable design. `canonicalDesignForm` excludes `layout`, so a
restack reports nothing in the diff and costs no solve-cache miss — exactly like a drag, and
for the same reason.

The alternative — reordering `design.nodes` — was rejected on the same grounds and would
have been silently broken: the canonical form SORTS arrays of id-bearing elements, so a pure
reorder produces an identical form. The diff would have reported no change to a document
that had changed.

**No `setLayer` command.** `move` already carries a whole `LayoutHint`, so a restack is the
command that already exists applied to a hint with a different `layer` — and its inverse is
exact and free. Same reasoning `duplicateNodes` uses for reaching for `addNode`.

**`placedNodes` is the single ordering authority.** It sorts by layer, stably, so ties fall
back to document order and a board nobody has restacked behaves exactly as before. Both the
painter and the picker already walked that list, so neither needed to learn about layers —
and the far-to-near re-sort in `renderableNodes` was DELETED rather than left: square-on it
sorted a constant, so it survived as a stable no-op, and a no-op that would silently outrank
the layer if depth ever varied again is worse than no sort at all.

"Already at that end" is asked of the paint order, not of the layer numbers — everything on
a fresh board shares layer zero, so the layers alone would call the front-most node "not yet
in front" and write a history entry that changes no pixel.

`tests/node-layers.test.ts` covers it, plus one in `tests/picking.test.ts` pinning that a
higher layer wins the POINTER too — the painter/picker agreement is the thing that would
break quietly.

Still open: a **layers panel**, Figma-style, listing nodes in paint order with direct
reordering. `layer` is the field it would drive; nothing else is needed for it to exist.

## The context menu became target-driven, without gaining a hit test

The menu was scoped to act on the SELECTION and to hold no hit test of its own, and the
reason was the lock: "a menu that addressed something else would be a second, quieter way to
reach a node somebody is holding." Both halves survive. What changed is that a **right-click
now makes the selection first**, in `viewport-controls`, where the board's one hit test
already runs — so the menu varies by target without ever asking what the target was, and the
lock stays honest because `setSelection` is still the only way in and still the gate.

`selectionAfterRightClick` in `context-target.ts` is the whole of it: bare board clears
(which is also a release — the selection IS the lock), an edge or its disc selects the edge,
and everything else resolves to the node or group it is drawn on. It produces no gesture,
which is the one thing that separates it from `clickOutcome`; both share
`selectionAfterClick` so "clicked a node already in a multi-selection" cannot mean two
different things.

Which gives four menus: nodes get Duplicate / Bring to Front / Send to Back / Group / Delete,
a group gets Ungroup and Delete, an edge gets Delete, and bare board gets Select all. Items
are hidden rather than disabled when they do not apply — **except Group**, which stays greyed
below two nodes because that rule is worth teaching and one more node is always reachable.

### The bug that made all of it look broken

Right-clicking never changed the selection, and the menu opened about whatever had been
selected before. Not a React timing problem, which is what it looked like:

```
pointerdown  button=2  target=CANVAS  captured=true
contextmenu            target=DIV     isCanvas=false
```

`onPointerDown` called `setPointerCapture` before it checked which button was pressed. While
a pointer is captured the compatibility mouse events retarget to the capture element, so
`contextmenu` arrived with the HOST as its target rather than the canvas, and
`onBoardSurface` turned the board's own right-click away. The menu still opened — Base UI
listens on the same element — which is what made it read as a hit test picking the wrong
thing rather than as one that never ran. Capture now happens only for the buttons that start
a gesture.

Worth recording how it was nearly missed: the first four browser checks all passed while the
bug was live, because in every one of them the right-click landed on what was **already
selected** — Group selects the group it just made, Select all selects the nodes. A check that
cannot fail is not a check. The four that replaced it each change the selection.

### A bracket round a multi-selection, which is also a target

Two nodes selected used to be two outlined cards and nothing joining them, and the GAP
between them belonged to the board — so a right-click aimed at "these two" landed on bare
board and cleared them. `selectionBounds` draws the bracket and answers the hit test, one
function, so the region you can see and the region you can hit cannot come apart.

Two or more nodes, because a box round one is a second outline on a card that has one
already. No fill, unlike the marquee: it is drawn above the cards it surrounds — it has to
be, or an overlapping node hides the side that crosses it — and any fill up there tints
every node inside. Tighter padding than `GROUP_PADDING`, because a group is a thing in the
document with room of its own and a selection is a bracket round what you happen to be
holding.

**It is DASHED, and that is the whole of the visual language.** One broken rectangle, no
corner furniture, no fill. The dash is carrying three distinctions at once: it is not the
grid, which is solid and runs edge to edge; not a group's panel, which is solid, rounded,
filled and drawn behind its members; and not the marquee, which is a screen rectangle with
a faint fill in its own colour. A broken line says transient in a way no amount of tuning a
solid one does, which is what a selection is against three neighbours that are all
permanent.

Dashed per SIDE rather than once round the perimeter, so every corner begins with a mark —
carrying a phase round the loop lands a gap on a corner whenever the sides do not divide
evenly, and a rectangle with a missing corner reads as a rendering fault. The period is
fitted to each side rather than clipped at its end, or the four sides each stop a different
distance short of their corner, which is the same fault by another route.

A faint solid box with firm corner ticks was built first and is recorded as rejected: at a
third of full alpha the box was indistinguishable from a grid line, and the ticks were a
FRACTION of each side, so any selection that was not square drew four Ls with one long arm
and one short one.

**Left-click deliberately does not get this.** A right-click asks about what you are
holding; a left-click changes what you are holding, and clicking into a gap to drop a
selection is a gesture people already have.

### Ungroup reaches a group through a node in it

Selecting a group at all means clicking its own region, away from every node in it — a
small target on a tight group, and no target at all on one whose members fill it. So
`ungroupSelection` dissolves the group a selected NODE belongs to as well as one that is
selected outright, and hands the members back selected: clearing would answer "ungroup
these" with nothing, and the nodes are all the group leaves behind.

Direct membership only, matching the matcher — `children` may name another group, but no UI
creates that shape, so recursing would resolve a relationship nobody can author yet.

It also took **Cmd/Ctrl+Shift+G**, which is what makes it a pair with Group rather than a
menu item that happens to live in a file called `keyboard-controls`.

One consequence worth naming: the menu now subscribes to the design, via `useDesign`, for
this one item. Every other item's applicability is a fact about the selection alone;
Ungroup's is a fact about the document, and a component that only re-renders on selection
change would go on offering it after a collaborator dissolved the group.

### Sizing

`attachViewportControls` hit its 400-line budget again and split the same way it did for
`click-target` and `hover-target`: `context-target.ts` (what a right-click addresses, and
whether a point is inside the bracket), `wheel-camera.ts` (the one input that touches
nothing but the camera), and `boardShowing`, which moved to `picking.ts` to sit beside the
`BoardShowing` type it builds.

---

## Step 7 — the resume paths, and the frame nobody was listening for, 2026-08-13

Driven from `window.realtimeStore` — `disconnect()` then `connect()` is a faithful reconnect,
because `disconnect` deliberately leaves `hasOpened` and `seenLogPosition` alone, which is
exactly the state a dropped socket is in. `window.WebSocket` was wrapped for the run so the
evidence is the protocol rather than a symptom on screen.

The first run recorded this, and it is the whole finding:

```
out {"kind":"resume","sinceLogPosition":74}
in  {"kind":"presence",...}
in  {"kind":"locks","held":[]}
```

The client asked. Nothing answered. Sending the **identical frame** a second later, on the
same connection, was answered immediately — so the protocol was never wrong and the timing
always was.

### Why every reconnect silently failed

Both adapters attached their message listener AFTER `await openSession(...)`, which is four
Redis round trips. A client sends `resume` the instant the handshake completes, and a socket
with no listener yet drops the event rather than queueing it. So the resume frame — the only
frame a client ever sends immediately on open — was the one frame guaranteed to be lost.

The failure is quiet, which is what made it survive three separately-passing test suites: the
client believes it asked, the server never heard, and it neither receives what it missed nor
is told to reload. It just diverges until something else brings it back into step.

### The fix, and why it is the shape rather than the line

`openSession` returns **synchronously** now. It does the join in the background as a `ready`
promise, and `receive` and `close` both await it — so an adapter attaches its listener before
the join finishes, and a frame that arrives mid-join is handled after it, in arrival order.

The alternative was five lines of buffering in each adapter, and it was rejected for the
reason this module exists at all: a third adapter would have to rediscover it. Returning
early makes the mistake unrepresentable rather than merely absent.

`close` waits on the same promise, which is the half that is easy to miss — a socket that
dies mid-setup would otherwise clear a subscription and an interval that do not exist yet,
and the join would create both a moment later with nobody left to collect them.

`RoomSession.ready` is exposed rather than kept private. It is a real fact about a session,
not test scaffolding: a caller that wants to know the room is up asks the same question
`receive` does instead of a second one.

### Verified, after

Both paths, on the frame the client actually sends on open:

| `sinceLogPosition` | buffer       | answer                                    | effect                    |
| ------------------ | ------------ | ----------------------------------------- | ------------------------- |
| 75                 | oldest is 76 | `resumed{mustReload:false, entries:[76]}` | `seenLogPosition` 75 → 76 |
| 0                  | oldest is 76 | `resumed{mustReload:true, entries:[]}`    | `router.refresh()`        |

And the ordering the client depends on holds: `presence`, `locks`, then `resumed`. Presence
and locks describe the room the gap is applied to, so a `resumed` that overtook them would
arrive against a roster the client had not been given yet.

`tests/session.test.ts` pins the shape with two cases that discriminate — a mid-join frame
answered after the join's own frames, and a session closed before its join finished still
tearing down. A third was written and deleted: "a `resumed` came back" passes with or without
the fix, since `receive`'s first `await` suspends either way and the frame lands by the time
the assertion looks. Second vacuous test this file has produced, and the second caught by
running the mutation rather than by reading it.

## Step 8 — a viewer's session, over a real socket, 2026-08-13

Signed in as `viewer-test@example.test` through the dev magic link — which prints to the
`pnpm dev` console when Resend is unconfigured, and is the whole reason a second account
needs no second GitHub login.

**The socket opens, and the role is `viewer`.** The gate is at the upgrade, not after it.

**Redaction holds on the wire.** Every roster entry the viewer received carried
`connectionId`, `userId` and `role` and nothing else — no `name`, no `image`. The board drew
two `?` avatars and "Someone else is here", which is exactly the intended reading: a viewer
is told a connection exists and gets its colour, and is not told whose it is.

**The write path refuses three times over, and each layer was checked separately.** The
store's own gate returned `rejection: { reason: "read-only" }` with the document untouched.
Below it, a `command` relayed straight from the console reached nobody, and a lock request
was refused — both fall under `openSession`'s viewer gate, which sits above every branch
except `resume` and `cursor`.

**A connection with no role is refused at the upgrade.** Two designs the account has no
collaborator row on both failed to open; the one with a `viewer` row opened. `404`, never
`403`, matching every other read path — an id that answers differently when it exists is an
enumeration oracle.

### Two things found while doing it, neither a bug in this phase

**Signing out does not close an already-open socket.** Authorisation happens once, at the
upgrade, so a revoked session keeps its room connection — presence, cursors and relay
included — until the socket happens to drop. Two owner connections stayed in the roster
after signing out, and `lsof` confirmed them as genuinely established TCP connections rather
than ghosts: they were another window's tabs, still holding sockets authorised before the
sign-out. Worth deciding about rather than inheriting; the shape of a fix is a session
version the heartbeat re-checks, which is more than this phase should take on.

**The ghost fix holds over real sockets.** Closing those tabs took the presence set to empty
and the established-connection count to zero, so every session was collected on its close
event. That is the same property `tests/session.test.ts` pins with a fake socket, confirmed
against the real one.

## Step 9 — the denied claim, and the half of it that was never true, 2026-08-14

The last open gate condition: _a lock denied after an optimistic local apply rolls back
through the command's inverse, and the rolled-back command never reached the other client._
The first clause held. The second was **false**, and had been since step 5 shipped.

### The rollback itself was fine; an hour in two tabs could not show it

The suspicion going in was the coalesced drag. Folding replaces a history entry rather than
appending to it, so the log holds a drag's LAST frame and none before it — and a reversal
computed against the wrong pre-state would put the node one frame back rather than where the
drag started. Two tabs gave three different answers across four runs, because a denial there
races an autosave and the runs were never controlled: **`granted: false` was not confirmed on
any of them**, which is a method failing, not evidence.

Settled in `tests/design-store.test.ts` instead, where the same arithmetic runs with the race
taken out. It was already correct: `rollbackPatch` computes each inverse against
`designAt(logPosition - 1)`, which is the document before the whole gesture, so a three-frame
coalesced drag reverses to its starting point. Three cases now pin it — a placed node, a node
with no hint (whose inverse is `unsetLayout`, not a move to where the auto-layout happened to
put it), and a multi-node batch where one refused member takes the whole gesture back.

Each was mutation-checked. The discriminating one is `claimedNodesOf`'s `batch` arm returning
`[]`: it fails all three and **none** of the rollback tests that existed before, which is the
evidence that the drag-shaped path was previously uncovered rather than merely untested.

### The relay had already gone out

`publishThrottled` is leading-edge — the first payload for a new key publishes immediately, by
design, so a stepper click relays with no added latency. A claim is made on SELECTING, and its
answer is a round trip away. So a click-and-drag dispatches inside that window, the first frame
is on the socket at once, and the denial then takes it back **on this client and nowhere else**.
Every other board keeps a move that no save will ever confirm, silently, and visible only to
the other person. The comment in `realtime-provider.tsx` asserting nothing was relayed had been
wrong for three steps.

**The fix is a gate on the relay, not on the dispatch.** The board stays optimistic locally —
invariant 6 — and what is withheld is only the broadcast. `RealtimeState.unansweredClaims`
holds what this client has asked for and not been answered about; `pendingRelay` takes it as a
**required** argument and drops any entry whose `claimedNodesOf` intersects it. Required rather
than optional because there is no correct use of the unfiltered list, which is exactly the
mistake that shipped.

Three details the shape depends on:

- **Keyed on `claimedNodesOf`, not on the locks map.** Most commands claim nothing — an edge, a
  group — and `addNode` claims an id nobody could hold. Gating those on a lock nobody ever
  asked for would hold them forever.
- **Only a claim that was actually sent counts.** `send` now reports whether it went, so a
  board with no room records nothing and gates nothing.
- **A viewer's claim is refused out loud.** A viewer may still select, and `openSession`'s
  viewer gate used to drop the acquire silently — a claim that could never resolve, which under
  the new gate is a deadlock waiting for the day a viewer can dispatch. It answers
  `granted: false` now, above the gate, without touching `acquireLock`.

### And then the fix had the bug in it, one layer down

First version cleared the claim BEFORE calling `onLockResult`, reasoning that the callback is
where both answers are handled. Wrong, and the browser caught what neither store's tests could:
zustand fires subscribers synchronously inside `set`, so clearing first ran the provider's
re-offer with the claim already settled and the refused entry **not yet withdrawn**. The edit
went out one step before the rollback removed it — the original bug, reintroduced by its own
fix, and passing every unit test.

Announced first, settled after. A denial rolls back, the document changes, the offer runs with
the claim still outstanding and withholds; then the claim clears, the offer runs again, and
there is nothing left to send. A grant does nothing in the callback, and the same clearing is
what releases the held frames.

Neither store can see this alone, which is why it survived to a live run. What is pinned now is
the ordering itself: `onLockResult` observes `unansweredClaims.size === 1`.

### Verified over two sockets

- **The happy path, which is what this change risks breaking.** Claim and edit in the same
  tick: zero `command` frames on the socket while the claim was outstanding, one after the
  grant, and the other tab's document showed the edit exactly once.
- **The gate condition, denied for real this time.** The other tab held the node —
  `HGETALL room:{…}:locks` named its connection throughout, and the claim was refused. B's three
  drag frames applied locally, **zero command frames left the socket**, and the node reverted
  when the denial landed.

### Found while verifying, and fixed in step 10

**A previewed remote command can reach the `design` column without ever entering the log.**
`applyRemotePreview` changes a client's document; that client's own autosave then writes its
whole design, including the preview, while the history entry belongs to the originator and is
only written when THEY save. The scratch design used for this run ends up with a row whose
node position no `designAt` over its log reproduces. This run created it — a relayed command
that was then abandoned is precisely the input — so the fix above closes the path that made it.
It is not closed in general: an originator that dies between relaying and saving leaves the
same divergence. A Phase 16 concern about who owns a row, not a Phase 17 one.

**Both of those readings were wrong, and step 10 has the corrected version.** It is not the
narrow originator-dies case — every peer in a room wrote the whole row on every edit — and it is
not somebody else's phase, since Phase 17 is what created the concurrency that exposed it.

## Step 10 — two holes step 9 opened onto, 2026-08-14

Step 9 ended by flagging two things as "found while verifying, not fixed here". Reading the
code properly made one of them bigger than the note said and split the other in half.

### The row and the log: not an edge case, the normal path

The note blamed an originator dying between relay and save. The chain is four links and none
of them is exotic:

1. `applyRemotePreview` produces a new `design` object — its whole job.
2. `startCloudAutosave` subscribed on `state.design !== previous.design`, which cannot tell a
   local edit from a previewed remote one.
3. For a pure spectator `pendingHistory` is empty.
4. `saveDesign` with no history takes a short path — a blind `updateMany` of the whole record,
   **no `expectedTip` check, no history append**.

So one edit in a room of N produced one authoritative write and N−1 blind full-row writes. The
tip check cannot help: a blind write never touches `design_history`, so there is nothing for it
to catch. Three consequences, of decreasing certainty:

- **Write amplification**, unconditional — every peer writes the whole row on every edit, all
  serialising on the same row.
- **Divergence**, realistic — if the author's save never lands, the row keeps a command the log
  never got. This is what the step 9 scratch design was showing, and the trigger was step 9's
  own bug: B relayed a move, rolled it back so never logged it, and A's blind autosave made it
  durable anyway.
- **Snapshot corruption**, narrow — `saveDesign` reads `existing.design` inside the transaction
  and feeds it to `designsBefore`, whose output becomes the `snapshot` column, the design
  BEFORE each command. A peer's blind write landing first makes that "before" already contain
  the command being logged, and position 1 always carries a snapshot. The author normally wins
  by about one RTT, so this needs their flush delayed past a peer's — not claimed as live.

**Fixed by making the log the test rather than the design.** This client's own work always moves
`history`; a previewed command waits in `pendingRemote` instead. Both halves of the condition are
load-bearing — without the identity check a peer typing steadily resets our debounce and holds our
own unsaved work back, and without the pending check a `confirmRemote` that APPLIES an entry we
never previewed brings the redundant write straight back. Off by default, because the scenario
scratch row keeps no log and the same rule would stop it saving at all.

**And the seam an edit-shaped gate cannot see.** The workload is not part of the Design
(invariant 4) and has no command, so a change to it has nothing pending — it took the same
no-history path and rewrote `design` too. Dragging the traffic slider could make a peer's unsaved
edit durable. `saveWorkload` writes one column, scoped by the same `writableBy`, and appends
nothing to the log because there is nothing to append.

**What is left, and it is a real residue.** A client that has its own pending work AND a peer's
preview still writes both, so the row can be briefly ahead of the log — self-healing when the peer
saves, permanent if they never do. Closing it means writing `designAt(tip)` rather than
`state.design`: by construction the row would then equal replay of the log. Not done, because it
turns "the screen and the row disagree" from impossible into a silent data-loss vector if anything
upstream ever diverges for a reason other than a preview, and that is a bigger blast radius for a
background write than the residue justifies. Named here rather than left to be rediscovered.

### Signing out is two problems, and `strategy: "jwt"` decides which is fixable

**Revoked access is authorisation, and is enforceable.** Authorisation happened once, at the
upgrade, and a socket lives up to `maxDuration` — thirty minutes. An owner removing a
collaborator, or taking a public link private, was telling them nothing: presence, cursors, locks
and command relay all continued, and under the bug above a peer's autosave could make their
relayed commands durable. The two composed into "a revoked editor can still write to a design
through somebody else's browser."

`openSession` takes a `revalidate` rather than importing `participantFor` — the same split that
keeps both adapters from inventing a permission model. Asked every sixth beat: liveness is Redis
and free, authorisation is a Postgres read, and a minute is short enough that "I removed them" is
true before anyone asks again. A downgrade closes too, because reconnecting picks the new role up
through the path that already computes it, where mutating `self.role` live would mean re-reading
every branch below for what it assumed at join. **A failed read is not a revocation** — Postgres
briefly unreachable would otherwise disconnect every editor in every room at once, an outage
amplified into a stampede to enforce a change that probably did not happen.

The `revoked` frame goes out before the close because a bare close is indistinguishable from a
network drop, and the client would spend its whole retry ladder discovering something that will
never succeed.

**Signing out is not enforceable, and saying so is the honest answer.** Sessions are JWTs
(`auth.ts`, and for a stated reason — the database strategy costs a query per session read), so
signing out deletes a cookie and leaves no server-side record to revoke. No heartbeat check could
see it. What was actually observed in step 8 was narrower than "signing out keeps the room"
anyway: the tab you sign out IN navigates away and its provider cleanup disconnects, and it was
the browser's OTHER tabs that lingered. `BroadcastChannel` tells them — it stores nothing, so
there is no key to clean up and nothing to reconcile with invariant 12, and a message never
reaches the context that posted it. Cooperative only, with the thirty-minute ceiling as the
backstop for a client that wants to hold its socket open.

### Verified over a real socket

A design owned by a fixture user with the signed-in account as an `editor` collaborator — which
is what makes a one-browser revocation test possible at all, since an owner cannot be revoked
from their own row. Joined as `editor`, the collaborator row deleted directly in Postgres, and
within one revalidation interval: the `revoked` frame arrived, the toast explained it, the client
landed on `/designs`, and the room's Redis roster went empty — so the session closed and let go of
everything on the way out. `history.length` did not move, which is the `replace` doing its job:
Back cannot walk into the design that just went away.

**The route still 404s, and that is not the same question.** A design you have no role on is
indistinguishable from one that does not exist, which is what stops the status being an
enumeration oracle — and the revoked case cannot be excused from it, because a route that answered
403 to "you used to have a row" would be exactly the oracle, readable by anyone holding an id from
an old link. So the status stays uniform and the navigation carries the kindness instead. The
first version refreshed in place and left somebody on a bare 404 with no way back; the answer to a
request and the answer to a person are different things.

## Step 11 — losing the socket, and noticing, 2026-08-14

The last unverified `Done when` bullet: _losing the socket leaves the board usable and the
presence UI honest._ Half of it was already true. The other half was two defects.

### The board half passes, and is worth stating precisely

With the room server killed mid-session: the edit applied, no rejection, and autosave wrote
BOTH the `design` column and the history entry to Postgres. Invariant 6 holds through a dead
socket — the room is an addition to the board, never a dependency of it.

Presence drained correctly too: no ghost participants, cursors or locks, and `unansweredClaims`
stayed empty, which is the specific thing step 10's relay gate could have broken. A gate keyed
on an answer that can never arrive would have held every edit off the socket forever; it does
not, because a claim that was never sent is never recorded.

### An outage was indistinguishable from a refusal

`RETRY_DELAYS_MS` is five attempts, about eighteen seconds, after which the store latched
`"refused"` on the reasoning that _a 401 will still be a 401 in five seconds_. That is true of a 401. The trouble is that the browser reports a failed handshake as an abnormal close **with no
status on it**, so the count was the only evidence available — and eighteen seconds of failure
is also what a deploy restarting the route looks like, or a laptop waking, or a tunnel dropping.
Every open tab went single-player permanently: `connect()` is called once, on mount, and nothing
re-armed it. Confirmed by bringing the server back and watching the client never return.

**A refusal is established by asking now.** Every check the route makes happens BEFORE the
upgrade and returns a plain `Response`, so an ordinary GET to the same path yields the status a
handshake cannot — `401` not signed in, `404` no role, `503` no realtime on this deployment, all
genuinely terminal. Anything else, including a request that does not complete at all, means keep
trying: forever, on a thirty-second cadence, because there is no longer any reason to stop.

Asked on every slow attempt rather than once, so access revoked DURING an outage still latches
instead of retrying against a door that closed while nobody was looking.

**And retry at once when a condition changes.** Thirty seconds is the right cadence for waiting
out an outage and the wrong one for a laptop that just woke: `online` and the tab becoming
visible are precisely the moments the answer has probably changed, and the browser announces
both. Each re-enters at the top of the ramp rather than continuing the last failure. Never from
`"refused"` — coming back online grants nobody a role, which is what makes that state safe to
treat as final now that it means what it says.

### And nothing said any of it out loud

`presence-roster.tsx` read `status` zero times. An empty roster after a drop is pixel-identical
to being the only person in the room, so the failure mode was: keep editing, nobody sees it,
nothing on screen differs from a quiet afternoon alone. For a tool whose premise is watching
each other work, that is the one state that must not look like the ordinary one.

The roster shows it now, and the sentence that matters is **"your edits are still being saved"**
— true (the autosave is a Server Action with nothing to do with the socket), and without it a
connection warning reads as _stop working_, which is the opposite of what this promises.
`CONNECTION_NOTICE` is a TOTAL map over `RealtimeStatus` rather than a partial one, so adding a
status fails the build until somebody decides whether it is worth interrupting for.

### Verified over a real socket

Killed the room server, watched the header change to "Reconnecting", waited well past the old
eighteen-second cutoff — still reconnecting, where it used to be refused for good — then
restarted the server and watched the client rejoin **on its own**, with no reload and no
interaction. `pnpm dev:realtime` has no watch mode, which is worth remembering: a stale server is
indistinguishable from a fix that does not work.

## Done when

- Two browsers, two accounts, one design: cursors move live, presence shows who is in the
  room, and a command dispatched in one appears in the other without a reload.
- An undo in one client appears in the other as the ordinary command it now is, with no
  special handling anywhere in the relay.
- A node being edited by one person visibly cannot be edited by the other, and the refusal is
  the same shape a read-only refusal already is.
- An ungraceful disconnect does not leave a stuck lock.
- A lock denied after an optimistic local apply rolls back through the command's inverse, and
  the rolled-back command never reached the other client.
- A reconnect inside the buffer window resumes from a delta rather than reloading, and a
  reconnect outside it falls back to a full reload — both exercised, not just the happy one.
- Two clients that dispatch concurrently agree on the order, and that order is `logPosition`; no code
  path sorts by `createdAt`.
- A viewer's session behaves as the gate decided, and a connection cannot be opened against a
  design the holder has no role on.
- ~~Losing the socket leaves the board usable and the presence UI honest.~~ **Done, and the
  second half was false twice over** — step 11.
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

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 17 — Presence, live cursors, and one editor per node

Two people open the same design and see each other work. Cursors move at 5Hz, a roster says who
is here, a node someone has selected cannot be selected by anyone else, and an edit in one board
lands in the other without a reload. Undo travels as the ordinary command Phase 15 made it, and
the persisted log Phase 16 built is what everybody orders against — neither needed a second path
for being shared, which is the whole reason those two were entry gates.

#### The gate reversed its own proposal about when a lock is taken

The scoping proposed acquiring on first mutation rather than on selection, reasoning that this is
a tool where people look far more than they edit, so locking on selection would hold nodes nobody
is changing. Both halves are true, and together they are an argument for the opposite. Acquiring
on the first keystroke means the keystroke happens before the answer does — the edit is
optimistic, and a denial has to take it back. Selecting is already the gesture that says "this one
is mine", it is reversible by clicking elsewhere, and it costs a round trip nobody is waiting on.

The rollback path still had to exist, because a claim and its answer are a round trip apart and a
drag starts on the same click that selects. It turned out to be the thing the phase got most wrong,
twice.

#### Five defects, all found by verification, none by reasoning

Everything below passed its own tests before it was found. That is the pattern worth keeping: each
lived in a seam between two parts that were individually correct.

**A reconnect asked what it had missed and was never heard.** `openSession` was `async`, so an
adapter could only attach its message listener after four Redis round trips. A client sends
`resume` the instant the handshake completes, and a socket with no listener discards the event
rather than queueing it — so every reconnect silently diverged. No gap, no `mustReload`, nothing in
a log. Found by sending the identical frame a second later by hand and watching that one get
answered. It returns synchronously now, which makes the mistake unrepresentable rather than fixed:
there is nothing left for the next adapter to remember.

**A refused lock rolled back locally and nowhere else.** The rollback itself was never broken — I
spent an hour in two browser tabs failing to prove otherwise, and the reason is worth recording: a
denial races an autosave there, and I never once confirmed `granted: false` on any run. Moving it
to a unit test settled it in minutes. What was broken was the other half of the same sentence in
the acceptance criteria: the relay's throttle publishes the first frame of a drag immediately, so
the edit was already on everybody's board before the denial arrived. Every other client kept a move
no save would ever confirm.

**Then the fix for that had the same bug one layer down.** Holding an edit until its claim is
answered needs the claim cleared when the answer arrives — and clearing it _before_ the callback
that performs the rollback means the re-offer runs with the claim settled and the entry not yet
withdrawn. The refused edit went out one step before it was taken back. Every unit test passed;
two tabs caught it in one run, because neither store can see it alone.

**Every peer wrote the whole document row on every edit.** Autosave subscribes to the design
changing and cannot tell a local edit from a previewed remote one; a spectator has nothing pending;
and a save with no history entries took a path with no tip check and no log append. So one edit in
a room of N produced one authoritative write and N−1 blind full-row writes — and if the author's
save never landed, the row kept a command the log never got. The fix is to make the log the test
rather than the design: your own work always moves `history`, a previewed command waits in
`pendingRemote`. The traffic model needed its own narrower write, being the one change with no
command behind it.

**Authorisation was a decision about a moment, and the socket lasts thirty minutes.** Removing a
collaborator told them nothing — presence, cursors, locks and relay all continued. The heartbeat
re-checks the role now, every sixth beat, and a failed read is deliberately not a revocation: a
brief Postgres blip would otherwise disconnect every editor in every room at once.

**And an outage was indistinguishable from a refusal.** The retry ladder ended after eighteen
seconds and latched "refused", on the reasoning that a 401 will still be a 401 in five seconds.
True of a 401 — but a failed handshake carries no status at all, so the same eighteen seconds
caught a deploy restarting the route and a laptop waking up, and every open tab went single-player
permanently. Nothing said so, either: the roster read `status` zero times, and an empty roster is
pixel-identical to being alone. A refusal is established by asking over HTTP now, where the route's
checks all happen before the upgrade and a real status code exists.

#### The two that were not realtime at all

Trying to model KZKT itself in KZKT failed, which is worth recording precisely because the tool's
claim is that it is for real systems. A WebSocket is a held slot rather than a rate, and the whole
engine propagates rates; Redis here is a coordination store and a message bus, not a cache. Both
are archetype gaps, and adding an archetype is an engine change — so they are written down and
waiting for a second case rather than built for the first.

And the renderer had no per-node z-order. It surfaced the moment a context menu could reorder
anything: nodes were drawn per kind, so a "bring to front" had nothing to move. `LayoutHint.layer`
in the sidecar and a container per node came out of that, along with the paragraph in invariant 5
explaining why paint order is not a violation of it — and why the tempting version, reordering
`design.nodes`, is the broken one, since `canonicalDesignForm` sorts them and the diff would report
no change to a document that had changed.

#### On the local server

`experimental_upgradeWebSocket` reads a context the Vercel runtime injects, so `next dev` cannot
open a socket at all and neither can `vercel dev`, which shells out to it. `pnpm dev:realtime`
serves the same rooms on port 3100. Only the upgrade is duplicated — presence, ordering, relay,
locks and redaction are one shared `openSession`, because a local server with its own idea of
permissions would let you test a model nobody deploys. It has no watch mode, which cost real time
twice: a stale server is indistinguishable from a fix that does not work.

1419 tests and 99 database tests, up from 1040 and 68 — measured by checking out `efdffb1` and
running both, not remembered. Every new test was checked by reintroducing the bug it guards, one
at a time; two of them were vacuous and only the mutation revealed it. Phase 17 is closed.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 17 — Presence, live cursors, and one editor per node

**Scoped 2026-08-11, closed 2026-08-14.** Full breakdown in `docs/roadmaps/17-presence.md`. Depends on
15 and 16. The realtime half of the plan Phase 14 came from.

Two people open the same `/designs/[id]` and see each other work: cursors at 5Hz drawn in Pixi,
a roster in the header, one editor per node, and a command dispatched in one board appearing in
the other without a reload. Undo travels as the ordinary command Phase 15 made it, and the
shared log Phase 16 persisted is what everybody orders against.

**The transport decision is settled: Vercel WebSockets with Upstash Redis for room state**,
chosen 2026-08-11 over PartyKit/Durable Objects. A Durable Object _is_ a room — a
single-threaded object where a lock is just a `Map`, correct by construction — and Redis
behind Vercel rebuilds that guarantee out of parts. What won it is that auth stops being a
problem at all: the WS route is the same Next app, so `auth()` and `designRoleFor` are the two
calls `[id]/page.tsx` already makes, and the whole short-lived-JWT design — token route,
`jose`, a secret shared across two deploy targets, an expiry to tune — evaporates. Three costs
accepted up front rather than discovered: cursor frames are metered `PUBLISH`es (~72k commands
per hour of active two-person movement at a throttled 10Hz), `maxDuration` caps the socket so
reconnect-and-resync is early work, and there is no `onClose` guarantee when an instance dies,
which is precisely why locks are TTL-based with refresh.

Three things are settled by earlier phases and not reopened here: undo relays as an ordinary
command (Phase 15), cursors are drawn in `render/` because N moving marks fail all three
conditions of the single HTML-over-canvas exception, and a locked node refuses through Phase
14's existing `readOnlyRejection` path.

One structural question the doc answers rather than defers: `src/realtime/` matches none of
the four patterns `eslint.config.ts` uses to name the impure side, and exempting the folder
gives up the guard that design exists for. The socket and live state go in
`src/realtime/store.ts`, pointer-driven code in `src/realtime/interaction/` — both already
match, and the pure half stays fenced with no exemption.

The five gate questions were answered, and one of them reversed its own proposal. **A lock is
acquired on SELECTING, not on first mutation** — the proposal had it the other way on the
grounds that people look more than they edit, which is true and is exactly why it was wrong:
acquiring on the first keystroke means the keystroke is optimistic and may be taken back, where
selecting is already the gesture that says "this one is mine". The rest: cursors at 5Hz with
interpolation, a relayed command's position comes from Postgres rather than any clock, a viewer
joins and is told who is present but not who they are, and a dropped socket leaves the board
fully editable.

**Eleven steps, and the last five were verification finding real defects.** Each is recorded in
the milestone with what made it invisible, because that is the transferable part:

- A `resume` sent on `onopen` was **dropped by every reconnect** — `openSession` was `async`, so
  an adapter could not attach its listener until four Redis round trips had finished, and a
  socket with no listener discards the event. Returning synchronously makes it unrepresentable.
- A lock denied after an optimistic apply rolled back correctly, but **the relay had already
  gone out**: the throttle's leading edge puts a drag's first frame on the socket immediately,
  so the rollback reached this client and nobody else. Fixed by holding an edit off the socket
  until its claim is answered — and the first version of that fix reintroduced the bug one layer
  down, by clearing the claim before the callback that rolls back.
- **Every peer wrote the whole `design` column on every edit.** Autosave could not tell a local
  edit from a previewed remote one, and a spectator has nothing pending, so the save took a
  no-history path with no tip check and no log entry. N−1 redundant full-row writes per edit,
  and a row that keeps a command the log never got whenever its author's save does not land.
- **Authorisation happened once, at the upgrade**, and a socket lives thirty minutes — so a
  removed collaborator kept presence, cursors, locks and relay until it dropped. The heartbeat
  re-checks the role now. Signing out is the half that cannot be enforced: sessions are JWTs, so
  there is no server-side record to revoke, and other tabs are told over `BroadcastChannel`.
- **An outage was indistinguishable from a refusal.** The retry ladder gave up after eighteen
  seconds on the reasoning that a 401 stays a 401 — sound, except a failed handshake carries no
  status, so a deploy or a sleeping laptop detached every tab permanently. A refusal is
  established by asking over HTTP now, and nothing else ever stops trying.

**Two things the phase found that are not realtime work.** Modelling KZKT itself failed on two
missing archetypes (see "Not scheduled" below). And the renderer had no per-node z-order at all,
which surfaced as an overlap bug the moment a context menu could reorder anything —
`LayoutHint.layer` and per-node containers came out of that, with the reasoning in invariant 5.
