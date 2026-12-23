# Demolition I — scoping notes

Investigation dated 2026-08-19, against `main` at `54710af`. Read-only; nothing in the
repo was touched. Authority for the arc is `docs/evidence/git-native.md`; house style taken from
`docs/roadmaps/19-the-file-format.md` / `-20.md` / `-21.md`.

---

## 1. What is actually there

### `src/realtime/` in full — 6 files, 2,030 lines

| File                                        | Lines | What it does                                                                                                                                                                               | Survives? |
| ------------------------------------------- | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| `src/realtime/message.ts`                   |   295 | The wire schema. `Participant`, `CursorPoint`, `PersistedEntry`, `ClientMessage`, `ServerMessage`, `visibleTo`, `channelFor`. Pure Zod, fenced with nothing granted.                       | **No**    |
| `src/realtime/store.ts`                     |   801 | The browser half of a room: socket lifecycle, retry ramp, `probeRefusal`, cursor throttle, relay throttle, lock claims, `seenLogPosition`, `resume`/`resumed` handling. `zustand/vanilla`. | **No**    |
| `src/realtime/storage/session.ts`           |   420 | The server half, transport-independent. Join, heartbeat, `revalidate`, redaction, relay, lock grant/release, `resume` → `replaySince`. Two adapters call it.                               | **No**    |
| `src/realtime/storage/room.ts`              |   376 | Redis keys. Presence ZSET+HASH, pub/sub, the 200-entry replay LIST, the lock HASH with three Lua scripts.                                                                                  | **No**    |
| `src/realtime/storage/participant.ts`       |    53 | `participantFor(designId, userId)` — resolves a role via `getDesignAccess` + `designRoleFor`. Third caller of a function `[id]/page.tsx` also uses.                                        | **No**    |
| `src/realtime/interaction/cursor-source.ts` |    85 | Attaches `pointermove`/`pointerleave`/`visibilitychange`, unprojects to world space, publishes.                                                                                            | **No**    |

The whole context goes. Nothing outside it imports `message.ts`'s types except the UI
that also goes.

### Who imports `@/realtime`

Exhaustive (`grep -rn "@/realtime" src tests scripts .storybook`):

- `scripts/dev-realtime.ts` — `participantFor`, `openSession`
- `src/app/api/rooms/[designId]/route.ts` — `participantFor`, `openSession`
- `src/components/canvas/board.tsx` — `attachCursorSource`, `type RealtimeState`
- `src/components/canvas/presence-roster.tsx` — `otherUsersInRoom`, `Participant`, `RealtimeStatus`
- `src/components/canvas/realtime-provider.tsx` — `createRealtimeStore`, `RealtimeState`, `RealtimeStore`, `roomUrl`
- `src/stories/canvas/PresenceRoster.stories.tsx` — `Participant`, `RealtimeStatus`
- 6 test files (below)

That is the complete inbound edge set. **`design/`, `board/`, `simulation/`, `registry/`,
`scenario/`, `shared/` import nothing from `realtime/`** — the seam runs one way, inward,
exactly as `realtime-provider.tsx` claims (it subscribes to the two stores; they never
call out). This is what makes the deletion tractable.

### The transport

- `src/app/api/rooms/[designId]/route.ts` — `experimental_upgradeWebSocket` from
  `@vercel/functions`, `maxDuration = 300`, three pre-upgrade checks (401 no session,
  404 no role, 503 no Redis).
- `scripts/dev-realtime.ts` — `node:http` + `ws`, decodes the Auth.js cookie by hand,
  `pnpm dev:realtime` on port 3100. Never bundled; nothing imports it.

### Redis

- `src/shared/infra/redis.ts` — `getRedis()`, `createSubscriber()`, `isRealtimeConfigured()`.
  Its **only** importers are `src/realtime/storage/room.ts`,
  `src/app/api/rooms/[designId]/route.ts` and `tests/db/room.db.test.ts`.
- `compose.yaml` — the `redis:8-alpine` service, its healthcheck and the `redis-data` volume.
- `src/shared/infra/env.ts` — `REDIS_URL` and `NEXT_PUBLIC_REALTIME_PORT` schema entries
  and the two `parseEnv()` members.
- `.env.example` — the `REDIS_URL` block and the `NEXT_PUBLIC_REALTIME_PORT` block.
- `.env.test.example` — the `REDIS_URL="redis://localhost:6379/1"` block.
- `tests/setup-db.ts` — `liveRedisUrl`, `testRedisUrl`, `redisDatabaseOf`, and the guard
  that refuses to run `test:db` when the two select the same Redis database. Lines 30,
  87–102.
- `package.json` — `dev:realtime` script; deps `ioredis`, `ws`, `@vercel/functions`,
  devDep `@types/ws`. Verified: **each has exactly one consumer, all inside the deletion
  set.** All four are removable.

### The Prisma schema — nothing

`prisma/schema.prisma` has ten models: `User`, `Account`, `Session`, `VerificationToken`,
`DesignVisibility`, `CollaboratorRole`, `Design`, `DesignHistoryEntry`,
`DesignCollaborator`, `Attempt`. **No lock table, no presence table, no room table.**
Locks and presence are Redis-only and TTL'd; `room.ts`'s own header says so ("Nothing here
is durable"). Zero migrations needed. Demolition I does not touch Postgres at all.

The one Postgres-adjacent thing is `participantFor`, which _reads_ `getDesignAccess` /
`designRoleFor` — deleting it removes one of three callers of `designRoleFor`; the other
two (`[id]/page.tsx`, the Server Actions) are untouched.

### Tests — 8 files that die outright, 3 that need surgery

Die outright:

| File                                       | Lines | `it`s |
| ------------------------------------------ | ----: | ----: |
| `tests/realtime-store.test.ts`             |   932 |   143 |
| `tests/session.test.ts`                    |   787 |    42 |
| `tests/db/room.db.test.ts`                 |   361 |    23 |
| `tests/selection-locks.test.ts`            |   198 |    16 |
| `tests/components/realtime-rearm.test.tsx` |   156 |     9 |
| `tests/components/cursor-source.test.tsx`  |   111 |     5 |
| `tests/db/participant.db.test.ts`          |   102 |     4 |
| `tests/cursor-layer.test.ts`               |    89 |     9 |

**≈2,736 lines and 251 `it`s.** That is the single largest evidence point for sizing.

Surgery, not deletion:

- `tests/design/design-store.test.ts` (1,988 lines, 114 `it`s) — the `rollbackDenied` block
  (lines ~1355–1780, 12 call sites) and the `confirmRemote`/`pendingRemote` block
  (~1826–1930) go; the `rebase` block (~432–575) and the `reseed` block (~576–665) stay.
- `tests/autosave.test.ts` (443 lines, 18 `it`s) — the `confirmRemote` test at ~274–300
  goes; the rebase-teardown test at ~399–415 stays but loses its realtime framing.
- `tests/components/session-channel.test.tsx` — 3 `it`s, all of `onSignedOutElsewhere`
  (see §4).

Also affected: `tests/board/node-geometry.test.ts` and `tests/simulation/graph.test.ts` if the holder mark
comes out of `board/node-geometry.ts` / `render/graph-layer.ts`.

### Storybook

- `src/stories/canvas/PresenceRoster.stories.tsx` — 5 stories (`Named`, `Overflowing`,
  `Anonymous`, `Alone`, `Reconnecting`), all with `play` functions, so all 5 are also
  vitest `stories`-project tests. Deletes whole.
- `src/stories/canvas/WorkspaceHeader.stories.tsx:53` — a comment explaining why it passes
  no `selfUserId`. Comment edit only.
- `src/stories/ui/Avatar.stories.tsx` — keeps `AvatarGroup`/`AvatarGroupCount` alive as a
  design-system story after `PresenceRoster` (their only app consumer) goes. See §4.
- `.storybook/main.ts` and `.storybook/stubs/` need no change — nothing stubs Redis today,
  because `redis.ts` is only ever reached from a route or a script.

### What disappears from the UI, and what it leaves behind

| Mark                                            | Where drawn                                                                                | What is left                                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| The roster (avatar stack, +N count)             | `presence-roster.tsx`, in `workspace-header.tsx:111`                                       | A gap on the right of the header, between the traffic bar controls and `share`/`history`/`account`. **Needs a look.** |
| The "Reconnecting" / "Not connected" plug badge | `presence-roster.tsx`, `CONNECTION_NOTICE`                                                 | Nothing — and nothing needs to replace it; there is no socket to lose.                                                |
| Live cursors (arrow + name chip, interpolated)  | `render/cursor-layer.ts`, two containers in `board-view.ts` (`cursors`, `cursorLabels`)    | Two containers come out of the `world.addChild` order at `board-view.ts:262`.                                         |
| The held-node header tint + holder disc         | `render/graph-layer.ts:263–276`                                                            | The node card's header band goes back to untinted. `headerBandBounds` stays (used elsewhere).                         |
| The holder's initials                           | `render/node-labels.ts` (`labels.holder`, 6 sites)                                         | One `Text` fewer per pooled card.                                                                                     |
| The five cursor colours                         | `shared/lib/colours.ts` `CURSOR_COLOURS`/`cursorColourFor`; `globals.css` 228–232, 308–312 | 5 `Tone` members × 4 `*_TONE` records = 20 entries, plus 10 CSS lines.                                                |
| "Someone else is editing this" toasts           | `realtime-provider.tsx:345–363`                                                            | The read-only toast in `design-provider.tsx:342` is the only refusal toast left, which is correct.                    |

**The header gap is the one visual decision this slice actually has to take.** Everything
else is a subtraction with nothing behind it.

---

## 2. The reconnect/replay machinery — precisely

`docs/evidence/git-native.md:46` and `:140` say the reconnect-replay machinery survives, repurposed
as the branch-moved-externally refresh. **It does survive, and it is not where the arc
implies it is.** There are two distinct mechanisms wearing that name:

### (a) The Redis replay buffer — dies, and should

- `src/realtime/storage/room.ts` — `REPLAY_LENGTH = 200`, `bufferPersisted`, `replaySince`
  (lines 46, 162–208). `replaySince` returns `null` when the gap predates the buffer.
- `src/realtime/storage/session.ts:275–283` — the `resume` handler, answering
  `{ kind: "resumed", mustReload }`.
- `src/realtime/store.ts:516–527, 587–591` — `seenLogPosition`, the `hasOpened` gate, the
  `resumed` branch.
- `src/realtime/message.ts:153, 245–255` — the `resume`/`resumed` schemas.

This is the _transport's_ catch-up, is entirely Redis-shaped, and has no analogue in a
git world. It goes with the socket.

### (b) `rebasedPatch` — the one that survives, and it is not Phase 17 code

**`src/design/reconcile.ts:109–212`.** `RebaseOutcome { patch, replayed, dropped }` and
`rebasedPatch(state, design, workload, seed)`. It seeds to the server's document via
`reseededPatch`, then folds this client's `pendingHistory(state)` on top with
`applyCommand`, renumbering from the server's tip, catching per-command failures and
reporting them as `dropped` labels rather than swallowing them. This is exactly "replays
queued commands atop a moved server tip and names what cannot be replayed."

Its dependency surface, verified by reading every import:

```
src/design/reconcile.ts
  → ./commands  (applyCommand, claimedNodesOf, DirtySet, emptyDirty, mergeDirty, wholeDesignDirty)
  → ./store     (designAt, localRefAt, pendingHistory — type-only cycle otherwise)
  → ./design, ./history, ./store (types)
  → @/simulation/workload (type)
```

**It imports nothing from `@/realtime`, nothing from `render/`, nothing from `board/`, and
nothing impure.** Git history confirms provenance: `git log -S rebasedPatch` returns one
commit, `cbf6ae9 feat(design): a refused save replays unsaved work instead of discarding
it` — it was built for the **autosave 409 stale-save** path, not for the socket.

Its wiring:

- `src/design/store.ts:151` declares `rebase`; `:543–547` implements it.
- `src/components/canvas/design-provider.tsx:174–205` is the single caller — an effect
  keyed on the `scene` prop that fires when the server's log tip exceeds
  `persistedThrough`, then toasts `dropped` / `replayed`.
- Two things trigger the `router.refresh()` that produces a fresh `scene`:
  1. `design-provider.tsx:300` — autosave got a 409. **Survives Demolition I.**
  2. `realtime-provider.tsx:120` — `onMustReload`. **Dies.**

**Verdict: `rebasedPatch` survives the deletion of everything around it, untouched, with a
live caller and live tests (`tests/design/design-store.test.ts:432–575`).** No preservation work
is required in this slice beyond _not_ deleting it — and the real hazard is the opposite
one, described in §5.

What must go with the relay, because it is genuinely socket-only:

- `reconcile.ts` `confirmedPatch` (:290–356) — files a _peer's_ persisted entry and
  renumbers around it. With no peers, unreachable.
- `reconcile.ts` `rollbackPatch` (:218–275) — takes back edits a lock refused.
- `persistedPatch` (:32–64) **stays but simplifies**: its `lastPersisted` / `localRefs`
  half exists only to pair a durable row with the ref it was relayed under.

---

## 3. Proposed phases

Two. The evidence for splitting, and against splitting further, is in each entry.

### Phase 22 — multiplayer comes out

**Scope.** Delete `src/realtime/` entire, the WebSocket route
(`src/app/api/rooms/[designId]/route.ts`), the local server (`scripts/dev-realtime.ts`),
`RealtimeProvider`, `PresenceRoster`, `render/cursor-layer.ts` and the two cursor
containers in `render/board-view.ts`. Unwire the provider from `canvas-providers.tsx` and
the `selfUserId` prop chain from `[id]/page.tsx` → `Workspace` → `WorkspaceHeader`. Take
`shared/infra/redis.ts`, the `redis` service in `compose.yaml`, `REDIS_URL` and
`NEXT_PUBLIC_REALTIME_PORT` from `env.ts` and both `.env*.example` files, the Redis guard
from `tests/setup-db.ts`, and `ioredis` / `ws` / `@types/ws` / `@vercel/functions` from
`package.json` — each verified to have no other consumer. Delete the 8 test files and
`PresenceRoster.stories.tsx`. Drop `src/realtime/**` from the `eslint.config.ts` fence
list and `"realtime"` from `COMMENT_PATH_CONTEXTS` in `scripts/check-code-style.ts`, per
the standing convention that a glob matching nothing enforces nothing. Take the header
decision: what, if anything, occupies the roster's slot.

**Why it is a phase and not a step.** It is the whole of a shipped feature coming out —
after it, the tool has one concurrency model and the sentence "KZKT is a single-player
editor" is true of the code rather than of a plan. It is also the only slice here with a
user-visible result and a product decision in it (the header). And it is the one that
makes `pnpm dev:up` a one-service compose file, which every developer's local setup
notices.

**Dependencies.** None unshipped. Genuinely nothing: it does not need the format
(Phase 19), the package move (Phase 20) or the CLI (Phase 21), and it does not touch
Postgres, so it does not need Demolition II either. **It could land first in the arc.**

**Size: L.** ~13 files deleted outright (6 realtime + route + dev server + redis.ts +
provider + roster + cursor-layer + story), ~12 edited, 8 test files and ~2,736 test lines
removed, 4 packages dropped. The realtime context alone is 2,030 lines.

**Unblocks.** Phase 23 (the lock surface has no writer left). Phase 20's move gets
smaller: `docs/roadmaps/20-multiplayer-comes-out.md:43` lists `realtime` under "Stays", and after this there is
nothing to list. Demolition II inherits a `compose.yaml` with one service and an `env.ts`
with two fewer optional fields.

### Phase 23 — the document forgets the room

**Scope.** Remove the lock/relay/preview surface from the two stores and the renderer, now
that nothing writes to it. From `design/store.ts`: `locks`, `selfConnectionId`, `setLocks`,
`rollbackDenied`, the `"held-by-another"` arm of `rejection` (and `rejectHeld` at :315),
`applyRemotePreview`, `confirmRemote`, `pendingRemote`, `localRefs`, `lastPersisted`,
`applyRemoteWorkload`, `localRefAt`, `pendingRelay`, and the `newRef` option. From
`design/reconcile.ts`: `confirmedPatch`, `rollbackPatch`, and the ref-pairing half of
`persistedPatch`. From `board/store.ts`: `locks`, `selfConnectionId`, `setLocks`,
`claimRefused`, `selectionRefusal`, `refusalOf`, `isHeldByAnother`, `heldByOthersIn`,
`withoutHeldNodes` and the re-gating in `selectNodes`. From `render/`: `HeldNode` and the
held branch in `graph-layer.ts:263–276`, `labels.holder` in `node-labels.ts`,
`heldNodes` from `BoardViewState`, `holderMarkCentre`/`HOLDER_MARK_RADIUS` from
`board/node-geometry.ts`. From `shared/lib/colours.ts` and `globals.css`: the five
`cursor-*` tones, their 20 `*_TONE` entries, `CURSOR_COLOURS`, `cursorColourFor`, and the
ten CSS custom-property lines. Delete `components/auth/session-channel.ts` and its call in
`account-menu.tsx` (see §4). Re-cut `tests/design/design-store.test.ts` and
`tests/autosave.test.ts`; delete `tests/components/session-channel.test.tsx`. Update the
`docs/roadmaps/17-presence.md` references in surviving comments — `board/store.ts:302`,
`canvas-providers.tsx`, `colours.ts:166` — which after Phase 22 point at a phase whose
feature is gone.

**Why it is a phase and not a step.** Two reasons, both about the diff's character. First,
after Phase 22 all of this is _inert but present_ — it compiles, every test passes, and the
maps are permanently empty. That is precisely the failure CLAUDE.md names for the pitched
camera: "a field nobody can change is state that misleads." Leaving it is a real defect,
and it earns its own landing. Second, this is surgery on the two hottest stores in the
app, with `dispatch`, `undo`, `redo` and `selectNodes` all threading through the code being
removed. Landing it inside Phase 22 would make a regression in undo attributable to either
a deleted socket or a re-cut reducer.

**Dependencies.** **Strictly after Phase 22.** Not reorderable: `realtime-provider.tsx`
pushes into `design.setLocks`, `interaction.setLocks`, `applyRemotePreview`,
`confirmRemote`, `rollbackDenied`, `claimRefused` and reads `pendingRelay`. The surface
cannot leave while the provider still calls it.

**Size: M.** ~2 files deleted (`session-channel.ts`, its test), ~14 edited, ~40 `it`s
re-cut across `design-store.test.ts` (12 `rollbackDenied` sites + the `pendingRemote`
block), `autosave.test.ts`, `selection-locks.test.ts` (already gone in 22),
`node-geometry.test.ts`, `graph.test.ts`.

**Unblocks.** Phase 20's move of `design/` — `design/store.ts` and `design/reconcile.ts`
are both in the moving set, and moving them with dead lock surface inside means touching
the same file twice. Also makes `render/`'s `BoardViewState` contract smaller before the
CLI phase argues about what the published language is.

### The three-phase alternative, and why I did not take it

Redis (`redis.ts`, `compose.yaml`, `env.ts`, both `.env*.example`, `tests/setup-db.ts`,
four packages) is separable — after Phase 22's app deletions it has zero importers. It is
~8 config files and no logic. I folded it into Phase 22 because leaving `redis.ts` and a
`REDIS_URL` behind with no consumer is the exact "glob that matches nothing" pattern
`CLAUDE.md` tells you to delete on the spot, and because the developer-facing change
(`pnpm dev:up` brings up one service now) belongs with the reason for it. If it is split
out, it is an S, and it depends only on Phase 22.

---

## 4. Things the arc has not accounted for

### `components/auth/session-channel.ts` dies as collateral

`onSignedOutElsewhere` has exactly one consumer: `realtime-provider.tsx:293`. Its partner
`announceSignOut` has one caller, `account-menu.tsx:10`. The whole BroadcastChannel
mechanism exists _only_ to make other tabs drop their sockets when you sign out — its own
header says so at length. After Phase 22 the listener is gone and the announcement has
nobody to hear it. **This is a file, a call site and 3 tests nobody has counted**, and it
is not obviously realtime code from its name or its location.

### `AvatarGroup` / `AvatarGroupCount` lose their only app consumer

Defined in `components/ui/avatar.tsx`, used in exactly two places: `presence-roster.tsx`
and `src/stories/ui/Avatar.stories.tsx`. After Phase 22 they are design-system components
with a story and no product usage. Keeping them is defensible (they are `ui/`), but it
should be a decision rather than an oversight.

### The registry corpus contains a realtime component and a realtime rule

`registry/components/realtime-server.yaml` and
`registry/rules/realtime-held-connection-sync.yaml`, plus `src/board/node-figures.ts:91`
(`HELD`, a connection-pool occupancy figure) and `src/render/type-icons.ts:419`
(`held: Plug2`, that figure's icon). **None of these are app multiplayer** — they are the
tool modelling _someone else's_ realtime server, shipped in Phase 11's registry expansion.
A grep-driven deletion will hit all four. They must survive untouched.

### `render/`'s published contract changes

`BoardViewState` loses `cursors` and `heldNodes`, and `board-view.ts` re-exports
`RemoteCursor` and `HeldNode` at lines 62–63. `CLAUDE.md` calls `BoardViewState` "a
published language". Two entries leaving it is a contract change worth stating in the
milestone rather than discovering in a diff.

---

## 5. Contradictions with `docs/evidence/git-native.md`

**These are the highest-value findings. Each is specific and cited.**

### C1 — The surviving replay machinery is misattributed, and the arc's plan for it has a gap

`docs/evidence/git-native.md:140–141`: "**Phase 17** (realtime) — deleted, except the
reconnect-replay machinery, which becomes the webhook-driven refresh when a branch moves
under an open session." And `:18`: "Phase 17's reconnect replay is a rebase with conflict
detection."

Both sentences locate the machinery in Phase 17. It is not there. `rebasedPatch` is
`src/design/reconcile.ts:144`, introduced by `cbf6ae9 feat(design): a refused save replays
unsaved work instead of discarding it` — the **autosave 409 stale-save** path, in the
`design` context, importing nothing from `@/realtime`. Phase 17 added a second _trigger_
(`onMustReload` → `router.refresh()`), not the mechanism.

That is not merely a credit error. It changes what has to be protected and when:

- **In Demolition I, nothing needs protecting.** `rebasedPatch` keeps a live caller
  (`design-provider.tsx:174–205`, reached via the 409 path at `:300`) and live tests
  (`tests/design/design-store.test.ts:432–575`). Deleting `realtime/` costs it nothing.
- **In Demolition II it is genuinely at risk.** Its only surviving trigger is
  `saveDesignAction` returning `statusCode: 409` from Postgres under
  `@@unique([designId, logPosition])`. Demolition II deletes Postgres, Prisma and the
  Server Actions. At that moment `rebase` has **zero callers** until Phase 25
  (repo-backed editing) supplies the webhook. A phase that leaves a 100-line pure
  function and 15 tests with no caller for two phases is the shape that gets deleted by
  a well-meaning dead-code sweep. **The arc should pin this in `docs/roadmaps/23-kzkt-check.md`
  explicitly, not in Demolition I.**

### C2 — The sequence puts Demolition I fourth, and it has no dependencies at all

`docs/evidence/git-native.md:157` sequences Demolition I after the format (19), the move (20) and
the CLI (21). The dependency analysis says it depends on none of them, and that two of
them get _cheaper_ if it goes first:

- `docs/roadmaps/20-multiplayer-comes-out.md:43` lists `realtime` under "**Stays**". If Demolition I lands
  first, that line has no subject and the move is one context smaller.
- Phase 20 moves `design/` — including `design/store.ts` and `design/reconcile.ts` —
  into `packages/kzkt/`. Both are gutted by Phase 23 (§3). Moving them and then gutting
  them touches the same two files twice, in the two phases the repo most wants to review
  as single-purpose diffs ("files moved, behaviour identical", `MILESTONE-20.md:84`).

The arc's ordering is defensible on value grounds — the CLI is the wedge and the
demolitions ship nothing a user wants. But the sequence is stated as provisional
(`:145`), and this is the concrete evidence for reordering. **At minimum, Phase 23
("the document forgets the room") should land before Phase 20**, even if Phase 22 does not.

### C3 — Redis is deleted here and something Redis-shaped returns two phases later

`docs/evidence/git-native.md:46` deletes "Redis with them." `:45` then says a "thin KV layer
remains for App refresh tokens, webhook dedupe, and a rebuildable designs-index cache" as
part of Demolition II.

So `ioredis` and `shared/infra/redis.ts` come out in Demolition I and a KV client goes
back in one phase later. If the KV layer is Upstash (which `redis.ts:17` and
`compose.yaml`'s redis comment already assume for production), this is a
delete-and-re-add of the same dependency and roughly the same singleton shape. Not a
blocker, but it should be a stated decision — either "yes, churn accepted, the new one is
a different client with a different contract" or "keep `redis.ts` through Demolition I and
re-point it in II." The arc currently reads as if it has not noticed.

### C4 — "It was live for nobody (`REDIS_URL` unset in production)" is unverifiable from the repo, and the code makes it _safe_ rather than _true_

`docs/evidence/git-native.md:46` justifies the deletion partly on the feature being dark in
production. Nothing in the repository can confirm a production environment variable —
`.env.example:` sets `REDIS_URL` and `.env.test.example` sets it too, and there is no
`vercel.json`. What the code _does_ confirm is that unset is a supported, tested state:
`route.ts` returns **503** when `!isRealtimeConfigured()`, and `realtime/store.ts:244`
lists 503 in `REFUSING_STATUSES`, so the client latches `"refused"` and stops retrying
rather than hammering. So the claim is consistent with the code and the risk is low — but
it is an assertion about a deployment, and the milestone should say so as an assertion
rather than as a fact the code establishes.

### C5 — Invariant 12's v3 text and `CLAUDE.md`'s Stack section

`docs/evidence/git-native.md:118–124` says invariant 12's v3 wording lands "when the demolition
phases ship, not before." Demolition I ships _half_ of what v3 describes: after it, no
Design data has ever been in Redis anyway (`room.ts` header: the replay buffer is "a cache
of rows Postgres already has"), so v12 is unchanged in substance. **But `CLAUDE.md` itself
carries four realtime paragraphs that become false the day Phase 22 lands** — the
"Realtime is a WebSocket route on Vercel" bullet, the Redis half of the Docker bullet, the
`realtime/` line in the Layout tree, and `CLAUDE.md:159`'s backticked
`realtime/storage/session.ts`. Those are Phase 22 edits, not Phase 23's and not
Demolition II's. Worth naming so the doc does not describe a socket that no longer exists.

---

## 6. Risks the arc has not accounted for

1. **The header has a hole.** `workspace-header.tsx:111` is the only thing between the
   traffic controls and the right-hand cluster. Nothing in the arc says what goes there.
   In a repo where `presence-roster.tsx:116` deliberately renders _nothing_ when alone to
   avoid layout shift, this is a real (small) design decision, not a delete.

2. **`selection-locks.test.ts` is 16 tests of a rule that reads as general.** Its own
   header calls `withoutHeldNodes` "the gate for the whole phase, in one place" and it
   covers every selection path — click, marquee, finding, inspector link. Deleting it
   removes coverage of `selectNodes` identity semantics ("an unchanged selection must not
   be a new object, or every lock broadcast re-renders everything subscribed to it",
   line ~37). That identity guarantee still matters after the locks are gone. **Some of
   those assertions should be re-homed rather than deleted.**

3. **`design-store.test.ts` is the riskiest file in the slice.** 114 `it`s, of which the
   rebase/reseed blocks (~432–665) must survive verbatim and the rollback/confirm blocks
   (~1355–1930) must go. Cutting the wrong side loses the coverage protecting the one
   thing the arc says survives.

4. **A silent `rebase` regression is invisible.** After Phase 22 the only path that
   exercises `rebasedPatch` in a browser is a 409 from a _concurrent editor_ — and after
   Phase 22 there are no concurrent editors in one session, so the only way to produce one
   is two tabs racing autosave. The path stays unit-tested but effectively unexercisable
   by hand. Worth stating in the milestone's "Done when."

5. **The `stories` vitest project drops 5 tests and the `db` project drops 27.**
   `tests/db/` goes from 7 files to 5. `tests/setup-db.ts`'s Redis guard exists solely for
   `room.db.test.ts`; removing it is correct but removes a safety rail whose sibling
   (the Postgres guard) must not be touched by the same edit.

6. **`@vercel/functions` removal.** It is referenced in `scripts/check-code-style.ts:1611`
   and `check-code-style.false-positives.test.ts:47,92` as the worked _example_ of a
   scoped package the comment-path rule must not try to resolve. Those are comments and
   test fixtures, not imports, so the dependency is genuinely removable — but a
   dependency-pruning script that greps for the name will find four hits and conclude
   otherwise.

---

## 7. Parallelism

### Alongside Phase 22 (multiplayer comes out)

**Can proceed:**

- **Phase 19 (the format).** Zero overlap — it adds `design/format/`, touches
  `canonical-form.ts` and the `Design` type's `id`. Neither is in the deletion set. The
  only shared file is `design/store.ts`, and 19's change there is `Design` losing its
  `id`, which is orthogonal to the lock fields.
- **Phase 21's CLI work** on `simulation/`, `registry/`, reporters, SARIF.
- Any registry, rules, solver or inspector work.
- Storybook/design-system work **except** `Avatar.stories.tsx`.

**Cannot proceed:**

- **Phase 23.** Hard-sequenced after (§3).
- **Phase 20 (the move).** It rewrites every import in the app; Phase 22 deletes a
  context and rewires five component files. Two whole-repo import churns in flight at
  once is unmergeable. Pick an order — and see C2 for the argument that 22 should be
  the one that goes first.
- Anything touching `components/canvas/board.tsx` (22 realtime/cursor/held references) or
  `workspace-header.tsx`.

### Alongside Phase 23 (the document forgets the room)

**Can proceed:**

- Phase 21's CLI and reporter work.
- Registry, rules and scenario authoring.
- `app/` route and auth work — Demolition II's early scaffolding does not collide, since
  23 touches no Server Action and no Prisma model.

**Cannot proceed:**

- **Phase 20.** Same reason, more sharply: 23 edits `design/store.ts`,
  `design/reconcile.ts` and `shared/lib/colours.ts`, all three of which are in Phase 20's
  moving set.
- Anything touching `board/store.ts` selection semantics, `render/graph-layer.ts` or
  `render/node-labels.ts` — the node-card work in particular, since 23 removes a band
  tint and a pooled `Text` from the same card `docs/roadmaps/18-issues-and-timeline.md` just changed.

### The one thing that can never overlap either phase

**Undo/redo or history work.** `design/store.ts`'s `dispatch`, `undo`, `redo`,
`markPersisted` and `pendingHistory` all thread through the fields Phase 23 removes, and
Phase 22 removes the provider that subscribes to `lastPersisted`. Phase 16's history panel
reads `persistedThrough` and the log window. Any concurrent edit there will conflict in
the reducer, which is the one place in this codebase where a bad merge is silent.
