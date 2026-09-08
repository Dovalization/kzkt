# Phase 36 — Postgres goes, and the container with it

The last database leaves. Identity becomes the Git provider account, sessions stay JWT, and
`pnpm dev:up` stops existing.

## Status

**Closed 2026-08-26.** All four steps landed, `pnpm check` passes on a clone with no Docker
running, and `grep -rn "prisma" src` returns nothing. Invariant 12's v3 text is in `CLAUDE.md`
and the arc `docs/evidence/git-native.md` opened is complete.

A fifth commit was not in the scope: **the copier deleted itself.** See the gate answers.

**Every dependency is done.** The arc puts this behind 35, 25, 26 and 27, and all four closed
today. What is left in Postgres is four Auth.js tables and nothing else.

**Smaller than it was, because two phases ate most of it.** The 2026-08-19 scoping note listed
~25 files and four dependencies; Phases 27 and 35 removed the design half already. `getPrisma`
now has **three importers in the whole repo** — `shared/infra/prisma.ts` itself,
`shared/infra/auth.ts`, and `.storybook/stubs/prisma.ts`.

## The trap, and why the old warning is about the wrong thing

`docs/evidence/scope-demolition-2.md` §3 warned that dropping the adapter changes what `token.sub`
means, and that "every design becomes invisible to its owner" because `designs.user_id` is the
Prisma uuid. **That version is moot** — Phase 35 deleted the table.

**A live version replaced it, and no document named it before this one.** Phases 32–35 put two
stores in IndexedDB keyed on that same uuid:

```
kzkt-workspace-<uuid>    every local repository, unpushed work included
kzkt-attempts-<uuid>     scenario progress
```

`auth.ts:202` is `if (token.sub) session.user.id = token.sub`, and `auth.ts:157` sets
`token.sub = user.id` — the adapter's uuid. Drop the adapter and `token.sub` becomes GitHub's
account id instead, so **every workspace becomes unreachable**. A workspace can hold the only
copy of a design; that is what the red "No remote" mark exists to warn about, and this phase
would cause it.

**Worse than the original in one specific way.** The old trap had a fix — a script joining
`designs → users → accounts` before the switch. **A Node script cannot write to IndexedDB**, which
Phase 34 established when it ruled out a browser repository as a migration target. So the remedy
has to run in the browser, which is why it is Step 0 rather than an afterthought.

## Decided in the gate interview, 2026-08-26

### The stores are re-keyed on the Git provider account id

It is the id `token.sub` becomes on its own once the adapter is gone, and it is readable **today**
from `accounts.provider_account_id` while the adapter still writes it. Re-keying first turns the
adapter's removal into a no-op for storage rather than a data loss.

There is exactly one sign-in provider, so one person is one identity — GitLab is a git-provider
CONNECTION rather than a way in (`git-provider/config.ts`, `GRANTED_CAPABILITY`), which is what
makes this safe. A second sign-in provider would make the same person two identities and two
workspaces, and that is a decision for whoever adds one.

### Existing stores are copied across, once

Read every file out of `kzkt-workspace-<uuid>` into `kzkt-workspace-<githubId>` and drop the old
one; the same for attempts. It runs on first load after the change, in the browser, because that
is the only place that can reach IndexedDB.

**The alternative was abandoning them**, which is the class of loss Phase 35's four rows were —
and it is not the same call. Those rows were judged one by one and the one worth keeping was
pushed first. A workspace holds designs with **no remote** by definition; today's holds two, and
"publish everything first or lose it" is a worse bargain than a copier that gets deleted.

**A browser-local id was the third option and was declined.** It would survive any identity
change for ever, at the cost of two accounts on one browser profile sharing a workspace — the
leak deliberately avoided for the attempt store on the same day (`scenario/storage/attempt.ts`).

### Dev sign-in keeps working, without a database

`authorize` returns `{ id: email, name, email }` rather than upserting a row. Two sessions on two
hosts still work, so the two-account verification it exists for survives — and `token.sub` becomes
the email, which is stable and per-account.

Deleting it was the alternative, on the grounds that a second GitHub account is the honest answer
— which `CLAUDE.md` already says about the printed magic link this replaced. Declined because it
costs nothing to keep once it stops needing Prisma, and losing it would make every future
two-session check need a second real account.

## What is actually there

| Piece                             | Fate                                                                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------- |
| `prisma/` — schema, 10 migrations | whole                                                                                               |
| `prisma.config.ts`                | whole                                                                                               |
| `src/shared/infra/prisma.ts`      | whole                                                                                               |
| `.storybook/stubs/prisma.ts`      | whole — nothing left to stub                                                                        |
| `src/shared/infra/auth.ts`        | the adapter, the Prisma dev-sign-in, and then the file collapses into `auth.config.ts`              |
| `compose.yaml`                    | postgres AND redis                                                                                  |
| `docker/postgres-init.sql`        | whole                                                                                               |
| `package.json`                    | `dev:up`, `dev:down`, `dev:reset`, and the `prisma generate`/`migrate deploy` prefixes on 4 scripts |
| `.github/workflows/check.yml`     | two service containers, `DATABASE_URL`, `REDIS_URL`                                                 |
| `src/shared/infra/env.ts`         | `DATABASE_URL`                                                                                      |
| dependencies                      | `prisma`, `@prisma/client`, `@prisma/adapter-pg`, `@auth/prisma-adapter`                            |

**Redis has had no consumer in `src/` since Phase 20** and nobody noticed until this scope was
written. It goes with the container it sits in.

**`auth.ts` collapses into `auth.config.ts`.** The adapter is its last Node-only content — that
is why `proxy.ts` had to be built from the config rather than from `auth`, and the split stops
being load-bearing the moment Prisma goes. Whether to actually merge them is Step 3's call, not
this document's.

## Steps

**The order is not a preference.** Step 0 must land while Postgres is alive, for the same reason
Phase 34 did: it reads a table this phase deletes.

### Step 0 — the stores are re-keyed, and the old ones copied across — **done**

The provider account id goes into the JWT at sign-in and into `session.user.id`; the two stores
are keyed on it; a one-shot copier moves what is already there. Postgres is untouched.

**Acceptance.** Sign out, sign in, and the workspace still lists what it listed — the same
repositories, the same local designs, the same scenario attempt. `kzkt-workspace-<uuid>` is gone
from IndexedDB rather than orphaned beside its replacement.

### Step 1 — name, email and image come off the profile — **no code needed**

**The premise was wrong, and the file already said so.** `auth.ts` records that
`session: { strategy: "jwt" }` means the adapter "stops owning session lookup" — so the session
was already built from the token rather than from a row, and Auth.js seeds that token from the
provider's profile whether or not an adapter exists. `read:user user:email` is requested, so
name, email and image arrive exactly as before.

**Verified rather than assumed**: signed out and in with the adapter removed, and the account
menu reads `Guilherme Doval / email` with the avatar rendered. The commit
author never went through Postgres at all.

### Step 2 — the adapter goes, and dev sign-in stops needing a database — **done**

`PrismaAdapter` comes off, `authorize` returns a synthetic identity, and
`allowDangerousEmailAccountLinking` goes with the linking it configured — there is no account
table to link in.

**Acceptance.** Signing in works with `DATABASE_URL` unset. `token.sub` is the provider account
id, and the workspace opened before the change is still there.

### Step 3 — Postgres, the container, and the dependencies — **done**

`prisma/` and eleven migrations, `prisma.config.ts`, `src/shared/infra/prisma.ts`, the Storybook
stub, `compose.yaml`, `docker/postgres-init.sql`, the `dev:up`/`dev:down`/`dev:reset` scripts, the
`prisma generate && prisma migrate deploy` prelude on four more, the CI services block,
`DATABASE_URL`, and four dependencies.

**`auth.ts` did NOT collapse into `auth.config.ts`, and the scope was right to leave it
conditional.** Two things still keep them apart, and neither is Prisma: `auth.ts` carries the Git
provider refresh, which reaches the network on a schedule the edge instance must not, and the
developer sign-in, which is an authentication bypass that has to be absent from a production
build. The "Do not" in `CLAUDE.md` was rewritten around the live reason rather than deleted.

**Redis went with it, and had been dead far longer.** Phase 20 removed the room state it held,
`compose.yaml` had already stopped declaring it, and what survived was a service container in CI
and an orphan container on a developer's machine. The Phase 36 scope claimed `compose.yaml`
declared both, which was wrong — read off `docker compose ps` rather than the file.

**Acceptance, met.** `pnpm install && pnpm check` passes on a clone with no Docker running and no
`.env` beyond the auth variables. `grep -rn "prisma" src` returns nothing.

### Step 4 — the copier goes — **not in the scope, and unavoidable**

Answering the first gate question turned out to be a commit rather than a date. See below.

## What this is not

**Not the end of an account.** Invariant 12 is unchanged: `proxy.ts` gates every route, and a
sign-in is still required. What changes is where the identity is kept, not whether there is one.

**Not a change to the Git provider connections.** They live in the JWT cookie already
(`git-provider/storage/connections.ts` reads `getToken`), so they are the one thing this phase
does not touch.

## Answered at the gate, 2026-08-26

### When the copier is deleted — **now, because its window closed with Step 2**

The question assumed the copier stayed live until every browser had run it, which is the thing
that "with more it is never provably finished" was worrying about. It is not what happens.

`RekeyStores` mounted on `session.legacyUserId`, and `auth.ts` set that only when `user.id` and
`account.providerAccountId` **differed** — which was true exactly while the Prisma adapter was
minting uuids. With no adapter, Auth.js derives both from the same value: `@auth/core`'s GitHub
profile returns `id: profile.id.toString()`, and that is also `providerAccountId`. So a sign-in
after Step 2 cannot produce a legacy id, and the only cookies still carrying one are cookies
whose copy has already run.

Keeping it would have been code that reads as live migration and is a no-op — `copyStore` finding
a non-empty destination and refusing, forever.

**The residual, stated rather than papered over.** A browser holding a store under the old uuid
that never signed in during the window between Steps 0 and 2 has no route back to it. Nothing
could have given it one: the id was a `User` row's primary key, and the table is deleted. This
was verified in the one browser that had a workspace, which is the whole population.

### Whether invariant 12's v3 text lands here — **yes, and it has**

This was the last demolition phase, so the condition `docs/evidence/git-native.md` set is met. The
statement form landed verbatim: _"No Design data on a KZKT server. A design's durable home is its
repository. A design with NO remote is durable in the browser and nowhere else, for a signed-in
user."_

The interim clause is gone with the choice it described — a design had one home at a time,
Postgres until migrated and a repository afterwards, and there is no Postgres. **What outlived it
is the half about a working copy and its remote being ONE home**, which is what stops a pushed
design looking like the rejected hybrid.

Three references inside the old text had rotted and were corrected while rewriting it:
`workspace/storage/fs.ts` is `filesystem.ts`, `requestDurableStorage` is
`requestPersistentStorage`, and the scenario attempt is no longer a `Design` row.

### What `dev:up` becomes — **nothing, and the README says so**

Setup is `pnpm install && pnpm dev`. The README said otherwise in three places — the setup block,
a paragraph explaining the three databases on one Postgres, and the note on why `test:db` sat
outside `pnpm check` — and `.env.example` opened by naming a Postgres every design lived in.

`compose.yaml` is **deleted rather than kept as a convenience**, which is the part worth writing
down: a container nothing reads is a thing a new contributor starts, waits for, and learns nothing
from.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 36 — the last database leaves, and an invariant reaches v3

Four commits, and the fourth was not in the plan.

The phase was scoped as "delete Postgres", which by the time it ran was a much smaller job than
its 2026-08-19 note described — Phases 27 and 35 had already taken the design half, leaving four
Auth.js tables and three importers of `getPrisma`. What made it interesting was not the deletion.
It was that a project can be one careless commit away from making every user's local work
unreachable, and the warning on file was about the wrong mechanism.

#### The trap, and why the recorded version of it had gone stale

`docs/evidence/scope-demolition-2.md` warned that dropping the Prisma adapter changes what
`token.sub` is — the adapter's uuid becomes the provider's account id — so every design would
become invisible, because `designs.user_id` held the uuid. True when written. Phase 35 deleted
that table, so read literally the warning had expired.

What had quietly inherited it was worse. `kzkt-workspace-<id>` and `kzkt-attempts-<id>` are
IndexedDB databases named after the same value, and **a workspace holds designs with no remote by
definition** — so the adapter's removal would not have made a design hard to find, it would have
made it unreachable with no other copy anywhere. The old trap had a migration script as its
remedy. This one cannot: a Node script cannot write to IndexedDB, which Phase 34 had already
established when it ruled out a browser repository as a migration target.

So the fix had to run in a browser, and it had to run **while Postgres was still alive**, because
the old id was only readable from a table this phase deletes. That is Step 0, and it is the whole
reason the steps have an order rather than a preference.

#### Step 1 was a premise, and the file it was about had already refuted it

The scope said name, email and image came off the adapter's `User` row and would need somewhere
else to come from. `auth.ts`'s own comment said `session: { strategy: "jwt" }` means the adapter
"stops owning session lookup" — which is the same sentence, pointed the other way. The session was
already built from the token, the token is seeded from the provider's profile, and `read:user
user:email` is requested. Nothing to do. Verified by signing out and in with the adapter removed
rather than by reasoning about it twice.

The commit author never went through Postgres at all.

#### The copier deleted itself

The gate had left three questions, and the first was "when is the one-shot copier deleted." It
reads a store keyed by an id that stops existing, so it becomes dead once every browser has run
it — and with more than one user that is never provably finished. A date seemed like the only
possible answer.

It is not what happens. `RekeyStores` mounts on `session.legacyUserId`, and `auth.ts` sets that
only when `user.id` and `account.providerAccountId` **differ** — which is true exactly while the
adapter is minting uuids. With no adapter, `@auth/core`'s GitHub provider returns
`id: profile.id.toString()`, and `providerAccountId` is the same value. The two can no longer
differ, so no future sign-in can produce a legacy id, and the only cookies still carrying one are
cookies whose copy already ran.

The window had closed with Step 2. Keeping the copier would have been code that reads as live
migration and is a no-op — `copyStore` finding a non-empty destination and refusing, forever. The
question had a commit for an answer rather than a date.

The residual is on the record rather than papered over: a browser holding a store under the old
uuid that never signed in during the window between Steps 0 and 2 has no route back to it, and
nothing could have given it one, because the id was a `User` row's primary key and the table is
deleted.

#### Redis had been dead for sixteen phases

The scope said `compose.yaml` declared Postgres and Redis. It declared Postgres. Redis was a CI
service container and an orphan container on this machine, left from a `compose.yaml` that had
stopped naming it — Phase 20 removed the room state it held and nothing noticed. The scope's claim
came from reading `docker compose ps` rather than the file, which is the kind of mistake that
looks like evidence.

#### What the deletion actually cost

`auth.config.ts` required `DATABASE_URL` to boot. It is the file that enforces "an account is
required", and its throw listed four variables; after this it lists three, because refusing to
start over a variable nothing reads is a worse failure than the one the throw exists to prevent.

The documentation was the larger half. The README said to run `pnpm dev:up` and
`prisma migrate dev` in three places, `.env.example` opened by naming a Postgres every design
lived in, and `CLAUDE.md` described a stack with a database in it — including a `storage/` context
that is "app-side whole because it speaks Prisma", which is an argument that survives its subject
intact: `workspace/storage/` speaks IndexedDB and still does not belong in something a CLI
imports.

#### Invariant 12 v3

`docs/evidence/git-native.md` wrote the text months ago and reserved it: it lands "when the demolition
phases ship, not before — the invariant describes the code as it is." This was the last of them.

> **No Design data on a KZKT server.** A design's durable home is its repository. A design with NO
> remote is durable in the browser and nowhere else, for a signed-in user — and the account
> requirement is untouched, which is the half of invariant 12 that never moved.

v1 was "no design data outside the browser", v2 "no Design data outside Postgres", and the arc
ends roughly where it started with the account requirement — the part that never moved — carrying
the difference.

The interim clause went with the choice it described. A design had exactly one home at a time,
Postgres until it was migrated and a repository afterwards, and there is no Postgres. What
outlived it is the half that stops a pushed design looking like the rejected hybrid: **a working
copy and its remote are ONE home, not two.** A clone and its origin are one repository in two
places, and reconciling them is not a sync process somebody has to write, it is what git is.

Rewriting the invariant found three references inside it that had rotted — `workspace/storage/fs.ts`
is `filesystem.ts`, `requestDurableStorage` is `requestPersistentStorage`, and the scenario
attempt is no longer a `Design` row. None of them would have been caught by a test, and the style
checker only sees the ones inside `src/`. A long invariant is a document that needs re-reading on
the phase that changes what it is about, which is an argument for landing v3 here rather than
carrying the interim text one phase further.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 36 — Postgres goes, and the container with it

**Closed 2026-08-26.** Full breakdown in `docs/roadmaps/36-postgres-goes.md`. The last database left:
identity is the Git provider account, sessions stay JWT, and `pnpm dev:up` no longer exists.
Setup is `pnpm install && pnpm dev`, with no service to start first.

**Invariant 12 reached v3 here**, which is what made this the end of something rather than one
more deletion. `docs/evidence/git-native.md` had reserved the text for "when the demolition phases ship,
not before", and this was the last of them: _no Design data on a KZKT server._

**The trap is live, and the warning on record was about the wrong thing.** The old note says
dropping the adapter makes every design invisible because `designs.user_id` is the Prisma uuid;
Phase 35 deleted that table. What replaced it is that `kzkt-workspace-<uuid>` and
`kzkt-attempts-<uuid>` are keyed on the same value, so the adapter's removal would make **every
workspace unreachable** — and a workspace holds designs with no remote by definition. The old
trap had a script as its remedy; **a Node script cannot write to IndexedDB**, which is why the
fix is Step 0 rather than an afterthought.

**The fix was to re-key first.** `token.sub` becomes the Git provider account id on its own once
the adapter goes, and that id was readable from `accounts.provider_account_id` while the adapter
still wrote it. Re-keying while Postgres was alive turned the removal into a no-op for storage.
Existing stores were copied across once, in the browser, rather than abandoned — the Phase 35
precedent did not apply, because those rows were judged one at a time and the keeper was pushed
first, where a workspace holds designs that by definition have nowhere else to be.

**And then the copier deleted itself, which was not in the scope.** It fired on a session field
`auth.ts` set only when `user.id` and `providerAccountId` differed — true exactly while the
adapter was minting uuids. With no adapter both are `profile.id.toString()`, so the window closed
with Step 2 and the gate question "when is it deleted" had a commit for an answer rather than a
date. Kept, it would have read as live migration and been a no-op forever.

**Redis went with the container** — no consumer in `src/` since Phase 20, and the scope's claim
that `compose.yaml` declared it was wrong: it was a CI service container and an orphan on one
machine, read off `docker compose ps` rather than the file.
