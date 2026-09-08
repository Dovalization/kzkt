# Phase 20 — multiplayer comes out

Phase 17 shipped presence, live cursors and one editor per node. This phase deletes all of
it. After this, KZKT has **one concurrency model**, and the sentence "KZKT is a
single-player editor whose collaboration layer is the forge" is true of the code rather
than of a plan.

## Status

**Scoped and shipped 2026-08-20**, from `docs/evidence/scope-demolition-1.md`. Second phase of the arc in
`docs/evidence/git-native.md`, and it depends on nothing — not the format, not the package move, not
Postgres. It could have gone first.

## Why now, and why before the package move

The arc's provisional sequence put the demolitions after the CLI. The scoping pass moved
this one up on two pieces of evidence, both about the phase that follows it.

**Phase 22 moves the engine into a package**, and that diff has to read as "files moved,
behaviour identical". Deleting a whole context first takes roughly 2,000 lines and eight
test files out of what the move has to carry.

**Phase 22 also moves `design/store.ts` and `design/reconcile.ts`**, both of which Phase 21
guts. Moving them and then gutting them touches the two files the repo most wants to review
as single-purpose diffs, twice.

## What this is not

**Not the end of the lock surface.** `design/store.ts` and `board/store.ts` keep `locks`,
`selfConnectionId`, `rollbackDenied`, `withoutHeldNodes` and the rest after this phase —
inert, compiling, permanently empty. That is a real defect and it is **Phase 21's**, for a
reason worth stating: this phase deletes a feature, and that one is surgery on the two
hottest stores in the app, with `dispatch`, `undo`, `redo` and `selectNodes` threading
through it. Landing both together would make a regression in undo attributable to either a
deleted socket or a re-cut reducer.

**Not Postgres.** Prisma, the Server Actions and every model stay. `prisma/schema.prisma`
has no lock table, no presence table and no room table — presence and locks were Redis-only
and TTL'd, and `room.ts`'s own header says nothing in it is durable. **Zero migrations.**

**Not the registry's realtime component.** `registry/components/realtime-server.yaml`,
`registry/rules/realtime-held-connection-sync.yaml`, `HELD` in `board/node-figures.ts` and
`held: Plug2` in `render/type-icons.ts` are the tool **modelling somebody else's realtime
server**, shipped in Phase 11. A grep-driven deletion hits all four. They survive untouched.

## Settled at scoping

### The header slot needs nothing, because it is already empty most of the time

The scoping pass called this "the one visual decision this slice actually has to take" —
what occupies the gap between the traffic controls and the right-hand cluster once the
roster goes.

Reading the component answers it: `presence-roster.tsx` returns `null` when you are alone,
with a comment saying why ("rather than an empty slot that shifts the header's contents the
moment somebody arrives"). **The solo layout is the shipped layout**, and it is what every
user in a single-editor session already sees. Nothing replaces the roster, and this is a
decision rather than an omission.

### `AvatarGroup` keeps its story and loses its product usage

`components/ui/avatar.tsx` exports `AvatarGroup` and `AvatarGroupCount`, used in exactly two
places: the roster, and `src/stories/ui/Avatar.stories.tsx`. After this phase they are
design-system components with a story and no consumer.

**They stay.** `ui/` is the design system and its job is to have parts before a screen needs
them; the story is real coverage and axe runs over it. This is the one place in the deletion
set where "delete unused code immediately" does not apply, because the rule is about code
nothing needs, and a design system's inventory is not that.

### `session-channel.ts` dies here, not in Phase 21

The scoping notes filed it under the next phase. It comes out here instead.

`components/auth/session-channel.ts` is a BroadcastChannel whose entire purpose is making
other tabs drop their sockets when you sign out — its own header says so at length.
`onSignedOutElsewhere` has one consumer, `realtime-provider.tsx`; `announceSignOut` has one
caller, `account-menu.tsx`. The moment the provider goes, the announcement has nobody to
hear it.

Phase 21's subject is a surface that is inert **and hard to see** — fields threaded through
reducers. This is a file, a call site and three tests whose only reason to exist dies in
this diff. Shipping a phase that knowingly leaves them is worse than the slightly wider
scope.

### The "live for nobody" claim is an assertion, and is recorded as one

`docs/evidence/git-native.md` justifies the deletion partly on the feature being dark in production
(`REDIS_URL` unset). **Nothing in this repository can confirm that** — `.env.example` sets
it, `.env.test.example` sets it, and there is no `vercel.json`.

What the code does establish is that unset is a supported, tested state: the route answers
**503** when `!isRealtimeConfigured()`, and `realtime/store.ts` lists 503 in
`REFUSING_STATUSES`, so a client latches `"refused"` and stops retrying rather than
hammering. The risk is low and the claim is about a deployment, so it is written here as an
assertion rather than as something the code proves.

### Redis goes, and comes back as something else

`docs/evidence/git-native.md` deletes Redis here and then wants "a thin KV layer" one phase later for
App refresh tokens, webhook dedupe and a designs-index cache. That reads like churn, so the
decision is stated rather than discovered: **`shared/infra/redis.ts` goes.**

It is 73 lines of `ioredis` singleton plus a pub/sub factory, and the pub/sub half is the
part `room.ts` needs and a KV layer never will. What returns is a client with a different
contract — key/value with TTLs, no subscriber, and very likely an HTTP one, since a Vercel
function and a long-lived TCP connection are a poor pair. Keeping this file through the
demolition to re-point it later would preserve the singleton shape and nothing else that
matters.

### `rebasedPatch` needs no protection in this phase, and does in a later one

The arc says the reconnect-replay machinery survives, and locates it in Phase 17. It is not
there. `src/design/reconcile.ts`'s `rebasedPatch` was introduced by
`fc459ea feat(design): a refused save replays unsaved work instead of discarding it` for the
**autosave 409** path, imports nothing from `@/realtime`, and lives in the `design` context.
Phase 17 added a second _trigger_, not the mechanism.

So in this phase it needs nothing: it keeps a live caller (`design-provider.tsx`, reached
from the 409 at the save path) and live tests. **The hazard is two phases out** — Demolition
II deletes Postgres and the Server Actions, and with them the only surviving trigger, which
leaves a 100-line pure function and its tests with no caller until repo-backed editing
supplies the webhook. That is the shape a well-meaning dead-code sweep removes, and it is
pinned in the demolition milestone rather than here.

### `render/`'s published language gets smaller

`CLAUDE.md` calls `BoardViewState` a published language. It loses `cursors` and `heldNodes`,
and `board-view.ts` stops re-exporting `RemoteCursor` and `HeldNode`. **`heldNodes` leaves in
Phase 21**, with the rest of the lock surface; `cursors` leaves here, with the layer that
draws them. Two entries leaving a published contract is worth stating rather than finding in
a diff.

## What was deleted

Deleted outright — 13 files, ~3,150 lines:

```
src/realtime/                            6 files, 2,030 lines — the whole context
src/app/api/rooms/[designId]/route.ts    the WebSocket upgrade
scripts/dev-realtime.ts                  the local server
src/shared/infra/redis.ts                the client and `isRealtimeConfigured`
src/components/canvas/realtime-provider.tsx
src/components/canvas/presence-roster.tsx
src/render/cursor-layer.ts
src/components/auth/session-channel.ts
```

Tests deleted — 9 files, ~2,838 lines and ~256 `it`s:

```
tests/realtime-store.test.ts             932   tests/session.test.ts            787
tests/db/room.db.test.ts                 361   tests/selection-locks.test.ts    198
tests/components/realtime-rearm.test.tsx 156   tests/components/cursor-source   111
tests/db/participant.db.test.ts          102   tests/components/session-channel 102
tests/cursor-layer.test.ts                89
src/stories/canvas/PresenceRoster.stories.tsx  5 stories, all with `play`
```

Edited: `canvas-providers.tsx`, `board.tsx`, `workspace-header.tsx`, `workspace.tsx`,
`app/designs/[id]/page.tsx`, `account-menu.tsx`, `render/board-view.ts`, `compose.yaml`,
`shared/infra/env.ts`, `.env.example`, `.env.test.example`, `tests/setup-db.ts`,
`package.json`, `eslint.config.ts`, `scripts/check-code-style.ts`, `CLAUDE.md`.

Packages dropped: `ioredis`, `ws`, `@types/ws`, `@vercel/functions`. Each verified to have
exactly one consumer, all inside the deletion set. **`@vercel/functions` is named in
`scripts/check-code-style.ts` and its false-positives test as the worked example of a scoped
package the comment-path rule must not resolve** — those are comments and fixtures, not
imports, so the dependency is genuinely removable and a name-grep will disagree.

## Steps

### Step 1 — the transport and the context

Delete `src/realtime/`, the route, `scripts/dev-realtime.ts` and `shared/infra/redis.ts`.
Unwire `RealtimeProvider` from `canvas-providers.tsx`, delete `PresenceRoster` and
`cursor-layer.ts`, take the two cursor containers out of `board-view.ts`'s child order and
`cursors` out of `BoardViewState`, and cut the `selfUserId` prop chain from
`app/designs/[id]/page.tsx` through `Workspace` to `WorkspaceHeader`. Delete
`session-channel.ts` and its call in `account-menu.tsx`.

**Acceptance.** `pnpm check` green. No file under `src/` names `@/realtime`, `ioredis` or
`isRealtimeConfigured`. The board draws, pans, selects and simulates.

### Step 2 — the tests

Delete the nine test files and the roster's stories.

The scoping pass flagged `tests/selection-locks.test.ts` as needing surgery rather than
deletion: it carries an identity assertion — an unchanged selection must not be a new
object, or every lock broadcast re-renders everything subscribed to it — described as
outliving the locks. **Reading the code says otherwise, and the file goes whole.** That
assertion is about `withoutHeldNodes` returning its input unchanged, and `withoutHeldNodes`
is lock code called only from `select` and `setLocks`. There is no general guarantee to
re-home: `selectNodes` is a plain constructor that returns a fresh object every call, so
the property it would state is not true of it.

Nothing else needs re-cutting **in this phase**. The lock surface in the two stores stays
until Phase 21, so its tests stay with it — `rollbackDenied`, `confirmRemote` and
`pendingRemote` are still reachable through the store's own API even with nothing pushing
into them. The cut in `design-store.test.ts` and `autosave.test.ts` belongs with the
surgery that makes those paths unreachable.

**Acceptance.** `pnpm test`, `pnpm test:db` and `pnpm test:stories` green. The `db` project
goes from 7 files to 5. Nothing under `tests/` or `src/stories/` names a deleted module.

### Step 3 — the config, and the glob that would match nothing

`compose.yaml` loses the `redis` service, its healthcheck and the `redis-data` volume —
`pnpm dev:up` brings up one service. `env.ts` loses `REDIS_URL` and
`NEXT_PUBLIC_REALTIME_PORT`; both `.env*.example` lose their blocks; `tests/setup-db.ts`
loses `liveRedisUrl`, `testRedisUrl`, `redisDatabaseOf` and the Redis guard — **and the
Postgres guard beside it must not move.** `package.json` loses `dev:realtime` and four
packages. `eslint.config.ts` drops `src/realtime/**` and `scripts/check-code-style.ts` drops
`"realtime"` from `COMMENT_PATH_CONTEXTS`, per the standing rule that a glob matching
nothing enforces nothing, silently.

**Acceptance.** `pnpm dev:up` starts Postgres alone. `pnpm test:db` still refuses to run
against the dev database.

### Step 4 — the documents that describe a socket

`CLAUDE.md` carries two things that become false the day this lands: the "Realtime is a
WebSocket route on Vercel" bullet — which is also where `realtime/storage/session.ts` is
named — and the Redis half of the Docker bullet. _(The scoping pass listed four, including
a `realtime/` line in the Layout tree. There is no such line; the context was never in that
tree.)_ `ROADMAP.md` gets the
phase entry. `docs/roadmaps/17-presence.md` is not rewritten — it is the record of what was built,
and a milestone that says "this shipped and was later removed" is more honest than one
edited to pretend otherwise.

**Acceptance.** No document describes a socket that no longer exists, and
`scripts/check-code-style.ts`'s comment-path rule finds no reference to a deleted file.

## Done when

- The app has no socket, no Redis and no second concurrency model.
- `pnpm dev:up` is one service.
- `pnpm check`, `pnpm test`, `pnpm test:db`, `pnpm test:stories` green.
- **`rebasedPatch` is untouched, with its caller and its tests.**
- Invariant 12 is unchanged in substance — no Design data was ever in Redis, since the
  replay buffer was a cache of rows Postgres already had. Its v3 wording still waits for
  the demolition that removes Postgres.

## Open, to answer at the gate

### A `rebase` regression becomes invisible by hand

After this phase the only path that reaches `rebasedPatch` in a browser is a 409 from a
concurrent editor — and there are no concurrent editors in one session any more, so
producing one means racing autosave in two tabs. The path stays unit-tested and becomes
effectively unexercisable manually. Whether that is acceptable until repo-backed editing
arrives, or whether it wants a deliberate way to provoke it, is a gate question.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 20 — multiplayer comes out

**Shipped 2026-08-20.** Full breakdown in `docs/roadmaps/20-multiplayer-comes-out.md`.

Presence, live cursors, one editor per node, the WebSocket route, the local realtime server
and Redis — all deleted. Thirteen files and roughly 3,150 lines of source, nine test files and
~2,838 lines of tests, four packages, one Docker service. After it, KZKT has **one concurrency
model**, and `pnpm dev:up` starts Postgres alone.

It could have gone first in the arc; it depends on nothing. It goes before the package move
because that diff has to read as "files moved, behaviour identical", and deleting a context
first takes 2,000 lines out of what the move carries.

**The one product decision turned out to be already taken.** The scoping pass called the
header gap "the one visual decision this slice actually has to take" — what fills the roster's
slot. `presence-roster.tsx` returns `null` when you are alone, with a comment saying why, so
the solo layout is the shipped layout and nothing replaces it.

Three claims from the scoping pass did not survive contact. The identity assertion in
`selection-locks.test.ts` was said to outlive the locks; it is about `withoutHeldNodes`
returning its input unchanged, and `selectNodes` is a plain constructor with no such property,
so the file went whole. `CLAUDE.md` was said to carry four false paragraphs; it carries two —
the Layout tree never listed `realtime/`. And `TEXT_SIZE.cursorChip` was in nobody's list, but
its only consumer was the deleted cursor layer.

**The lock surface is still there** — `locks`, `selfConnectionId`, `rollbackDenied`,
`withoutHeldNodes`, the held-node tint — inert, compiling and permanently empty. That is
Phase 21, deliberately: this phase deletes a feature, and that one is surgery on the two
hottest stores in the app, where a regression in undo must not be attributable to either.
