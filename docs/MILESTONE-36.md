# Milestone 36 — Postgres goes, and the container with it

The last database leaves. Identity becomes the Git provider account, sessions stay JWT, and
`pnpm dev:up` stops existing.

## Status

**Scoped 2026-08-26, gate questions answered. Not started.**

**Every dependency is done.** The arc puts this behind 35, 25, 26 and 27, and all four closed
today. What is left in Postgres is four Auth.js tables and nothing else.

**Smaller than it was, because two phases ate most of it.** The 2026-08-19 scoping note listed
~25 files and four dependencies; Phases 27 and 35 removed the design half already. `getPrisma`
now has **three importers in the whole repo** — `shared/infra/prisma.ts` itself,
`shared/infra/auth.ts`, and `.storybook/stubs/prisma.ts`.

## The trap, and why the old warning is about the wrong thing

`docs/scoping/scope-demolition-2.md` §3 warned that dropping the adapter changes what `token.sub`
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

### Step 3 — Postgres, the container, and the dependencies

`prisma/`, the config, the client, the stub, `compose.yaml`, the init script, the scripts, the CI
services, `DATABASE_URL`, and four dependencies. `auth.ts` collapses into `auth.config.ts` if
nothing else keeps it apart.

**Acceptance.** `pnpm install && pnpm check` passes on a clone with no Docker running and no
`.env` beyond the auth variables. `grep -rn "prisma" src` returns nothing.

## What this is not

**Not the end of an account.** Invariant 12 is unchanged: `proxy.ts` gates every route, and a
sign-in is still required. What changes is where the identity is kept, not whether there is one.

**Not a change to the Git provider connections.** They live in the JWT cookie already
(`git-provider/storage/connections.ts` reads `getToken`), so they are the one thing this phase
does not touch.

## Open, to answer at the gate

- **When the copier is deleted.** It is a one-shot that reads a store keyed by an id that will
  not exist after Step 2 — so it needs the old uuid from somewhere, and it becomes dead the
  moment every browser has run it. With one user that is one load; with more it is never provably
  finished.
- **Whether invariant 12's v3 text lands here.** `docs/GIT-NATIVE.md` says it lands "when the
  demolition phases ship, not before", and this is the last of them. The current wording is an
  interim clause about a design having two possible homes, and after this there is one.
- **What `dev:up` becomes.** Nothing needs a container after this, so the script and
  `compose.yaml` go — but `DEV_SIGN_IN` still needs `.env`, and a contributor who has always run
  `pnpm dev:up` first will need the README to say what replaced it.
