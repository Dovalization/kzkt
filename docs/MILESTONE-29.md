# Milestone 29 — the forge identity

Before anything can read or write a repository, the app has to be able to act on the
forge **as you**. This phase decides which credential does that, where it lives, and how
it stays fresh — and it settles the two questions the scoping pass left open, one of
which turns out to dissolve the other.

## Status

**Scoped and shipped 2026-08-20.** Sixth phase of the arc in `docs/GIT-NATIVE.md`.
Additive: nothing is removed, nothing changes behaviour for a signed-in user today.

## The two open questions, settled

`docs/GIT-NATIVE.md` carried both under "Open, raised by the scoping pass", and the
scoping note predicted the order: _"This decides whether the App phase needs the KV layer
at all."_ It does, and the answer is no.

### Which credential — a GitHub App, and two tokens with different jobs

`auth.config.ts` declares `GitHub` with **no scopes at all**, so today's token carries
next-auth's default (`read:user user:email`) and cannot write to any repository.
`Account.access_token` is persisted by the Prisma adapter and **read nowhere**. So
whatever this phase decides, it is deciding it from scratch rather than changing something.

**A GitHub App, not the OAuth App we have.** The deciding argument is the permission
prompt. An OAuth App that writes to a private repository needs the `repo` scope, which is
all-or-nothing across **every repository the user can reach** — an alarming thing to ask
at sign-in for a tool whose job is to hold a few design files. A GitHub App is installed
per repository, so the user chooses. The Checks API needs an App anyway, at the PR slice;
this brings the choice forward to where it costs nothing rather than making it a migration.

**Two tokens, split by what they act AS**, and the split is not a detail:

| Token          | Acts as  | Used for                                     |
| -------------- | -------- | -------------------------------------------- |
| user-to-server | the user | reading and writing designs, commits, PRs    |
| installation   | the App  | Checks, webhooks — things the App does alone |

The user token is what makes a commit say **you** wrote it. Phase 16 built an authored
history and the arc explicitly keeps it — translated to git log rather than dropped — and
an installation token produces commits authored by a bot, which would quietly undo that.
Where the two overlap, the user token wins.

Only the user token is in scope here. The installation token is minted from the App's
private key on demand and cached to expiry in memory; it has **no consumer until Checks**,
and building it now would be building against none.

### What backs the KV layer — nothing, because nothing needs it yet

The arc's reason for a KV layer, in its own words, is "App refresh tokens, webhook dedupe,
and a rebuildable designs-index cache". The first of those is this phase's, and it
dissolves: **the token rides the session.**

Auth.js is already `session: { strategy: "jwt" }`, and this app never sends a session to
the client — there is no `SessionProvider` and no `useSession` anywhere; every consumer is
a Server Component or a Server Action calling `auth()`. So the encrypted JWT is a durable,
per-user, server-only store that already exists, already survives a deploy, and needs no
service. A token and its refresh token are a few dozen bytes in a cookie that already
carries a user id.

The other two reasons are real and are not this phase's. Webhook dedupe arrives with the
PR slice; the designs-index cache arrives with repo-connect, and the scoping note argues it
should cache **tree shas** rather than parsed documents. When the first of them lands, the
direction is Upstash over HTTP rather than `ioredis` over TCP — a Vercel function and a
long-lived TCP connection are a poor pair, which is the same reasoning that let Phase 20
delete `redis.ts` outright rather than re-point it.

**So Phase 29 is not "a forge App and the KV layer it needs".** It is the forge identity,
and it is smaller than the arc's table says.

## Settled at scoping

### The refresh rules are their own module, because `auth.ts` is stubbed in tests

`tests/stubs/auth.ts` replaces `@/shared/infra/auth` wholesale — the real module imports
`next-auth`, which resolves `next/server` through an export condition only Next's bundler
sets up. Anything put in `auth.ts` is therefore untestable by construction.

So the part with rules in it — when a token is stale, what a refresh response folds into,
what happens when a refresh fails — is `shared/infra/forge-identity.ts`, a pure module with
no `next-auth` import. `auth.ts` keeps only the wiring: read `account` on sign-in, call the
pure function on every subsequent request.

### A failed refresh marks the session rather than throwing

A refresh token expires, or is revoked when the user uninstalls the App. The `jwt` callback
cannot meaningfully throw — Auth.js would treat it as a broken session and sign the user
out of the product because a forge credential lapsed, which is the wrong blast radius for a
tool where most of what you do needs no forge at all.

So a dead credential becomes `forge: { status: "expired" }` on the token. The user stays
signed in, the app knows it cannot reach the forge, and the fix is a re-authorisation
prompt rather than a sign-out.

### The token never reaches `session`

`session` is Auth.js's client-facing shape, and it is serialised whenever a client asks for
it. Nothing does today — but "nothing does today" is exactly how a credential ends up in a
client bundle a year later, when somebody adds a `SessionProvider` for an unrelated reason.

The accessor reads the JWT directly and is `server-only`, so importing it from a Client
Component fails the build rather than shipping a token.

## The shape

```
src/shared/infra/forge-identity.ts   Pure: staleness, refresh folding, the expired state.
src/shared/infra/forge-session.ts    server-only: reads the JWT, refreshes, hands back a token.
src/shared/infra/auth.config.ts      The App's client credentials and the scopes it asks for.
src/shared/infra/auth.ts             Wiring only — `account` in on sign-in, pure call after.
```

## Done when

- A signed-in user's session carries a forge credential, or says why it does not.
- An expired credential refreshes without the user noticing, and a dead one marks the
  session rather than signing anybody out.
- The token cannot be imported into a Client Component.
- No KV layer, no new service, and `docs/GIT-NATIVE.md`'s two questions are struck.

## Open, to answer at the gate

- **Whether the draft repo is created at sign-in or on first write.** The scoping note calls
  this "the single largest unknown" in repo-connect and it is genuinely that phase's, but it
  is the first thing that will exercise this one — a token that works for `GET /user` and
  fails on `POST /user/repos` is a discovery best made early.
- **What a user who installed the App on no repositories sees.** An App with an installation
  and zero repository grants is a legitimate, reachable state that has no analogue in the
  OAuth App this replaces.
