# Phase 29 — the forge identity

Before anything can read or write a repository, the app has to be able to act on the
forge **as you**. This phase decides which credential does that, where it lives, and how
it stays fresh — and it settles the two questions the scoping pass left open, one of
which turns out to dissolve the other.

## Status

**Scoped and shipped 2026-08-20.** Sixth phase of the arc in `docs/evidence/git-native.md`.
Additive: nothing is removed, nothing changes behaviour for a signed-in user today.

## The two open questions, settled

`docs/evidence/git-native.md` carried both under "Open, raised by the scoping pass", and the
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

## The modules, and what each one owns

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
- No KV layer, no new service, and `docs/evidence/git-native.md`'s two questions are struck.

## Superseded in part, 2026-08-20

**This phase assumed one forge, and that is wrong.** The identity provider and the
destination are different things: sign in with GitHub, push to GitHub and GitLab at once —
the motivating case being a repository migrating between them with both live until cutover.

So `token.forge` becomes a keyed set, refresh becomes per-forge, and connecting a second
forge is **not** a sign-in, since Auth.js models account-linking through the adapter's
`Account` table that this arc deletes. `docs/evidence/git-native.md`'s "Destinations" entry carries
the model; the work is not done here.

What survives unchanged is everything below: a GitHub App rather than an OAuth App, the
user-to-server / installation split, the credential riding the JWT rather than a KV layer,
and the rules living outside `auth.ts` so they can be tested at all.

## Answered at the gate, 2026-08-20

Both questions turned on one fact, which was checked rather than assumed. GitHub lists
`POST /user/repos` as **`administration` · write · UAT · ✗**: a GitHub App **can** create a
repository in a user's personal namespace, but only with a **user** access token, never an
installation one.

That vindicates this phase's token split — creating the draft repo is exactly a thing done
AS the user — and it prices the feature. `administration: write` is what somebody reads at
install time as _"this app can create and delete my repositories"_, which is the alarming
prompt an App was chosen to avoid. Auto-provisioning would have put it straight back.

### The draft repo is not created for you — REOPENED 2026-08-20, deferred to Phase 31

**As decided here: KZKT never creates a repository.** The App asks for `contents: write` and
nothing more, and the user picks an existing repository or makes one — in GitHub's own
new-repository flow, which they already know and which we can deep-link.

The cost is real and accepted: shape A promised "the provider is your disk", a zero-ceremony
scratch space, and one repository choice now stands between sign-in and a saved design. What
it buys is an install dialog nobody has to think hard about, which is the thing the App
decision was for.

**Reopened the same day this shipped**, on the argument that a tool which cannot make you a
place to put things is doing half a job. Not resolved here: **deferred to Phase 31**, which is
where a design first needs a home with no repository yet, and therefore the first point where
the trade can be judged against a working first run rather than in the abstract. Nothing in
Phase 30 needs it — connecting an existing repository is the whole of that phase — so the
deferral blocks nothing.

Two things the re-check added, so Phase 31 does not start from scratch.

**One claim here was too strong, and it is corrected.** `administration: write` on an App is
NOT "the same alarming prompt in a different dialog" as an OAuth App's `repo` — that
comparison appeared in `git-provider-identity.ts` and was wrong in both directions. App
`Administration` is narrower: it grants no content access to the user's other repositories,
which `repo` does. It is also the one permission whose own description says _deletion_, and
GitHub permissions are all-or-nothing, so **every installer would see it — including the
majority who connect a repository that already exists.** That is the real cost, and it is
about who pays rather than about how the sentence reads.

**There is a third option neither this phase nor the arc had considered**, and it may beat
both. `github.com/new` takes prefill parameters — `owner`, `name`, `description`, `visibility`,
and crucially `template_owner` / `template_name`
([GitHub docs](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository)).
So "Create a repository" can be one click, cost no new permission at all, and hand back a
repository that ALREADY contains `.kzkt/` and a `kzkt check` workflow — which is strictly more
than `POST /user/repos` would give, since that creates an empty one. The CI gate is the wedge
(`docs/evidence/git-native.md`), so arriving with it wired is the better outcome, not a consolation.

What it costs: a round trip through GitHub's own page, and afterwards KZKT has to work out
which repository came back rather than knowing. Phase 31 decides.

Lazy-versus-eager barely mattered next to that — the permission is the same either way, and
lazy only moves the surprise later. A repository materialising in your account minutes after
you granted something is more unsettling, not less, than one that appears while you are
reading the dialog.

### Zero repository grants is the normal first state, so it is a screen rather than an error

With nothing auto-created, an installation with no repositories is where every new user
starts. The empty state is therefore the onboarding screen and has to be good rather than
defensive: _your designs live in a repository you own; pick one, or make a new one._

### The canvas comes before the forge

The deeper risk was upstream of both questions. Today: sign in → New design → canvas. Under
the arc as written: sign in → install the App → choose repositories → New design → canvas.
For something positioned as portfolio-now, the first thing an evaluator would meet is a
permissions dance, and the canvas is the thing that makes the product good.

**So a signed-in user reaches the canvas immediately, on a design that lives in the browser
session until it is given a home.** "Save to a repository" is the action that connects.

**This needs no change to invariant 12, and the invariant says so itself.** Its stated test
is _"would this storage let someone use the tool across a reload without ever having an
account? If yes, it's the kind that's gone."_ Both halves fail here: an account is required
to reach the canvas at all, and the design dies with the tab. It is the same shape as
`storage/scenario/pending-attempt.ts`, which the invariant already names as the kind that
was never the problem.

What this is NOT is the local-only mode Phase 9 killed. That was durable Design data in
IndexedDB, usable across reloads by somebody with no account — every clause of which is
false here. The distinction is worth writing down because the two look alike from a
distance, and the next reader will be someone deciding whether to widen it.

The cost to carry: losing ten minutes of work to a stray reload is a worse experience than
anything local-only mode had. That makes the arc's `dirty` sync state load-bearing rather
than decorative — an unsaved design has to say so loudly, and this is the phase that gives
that state its reason to exist.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 29 — the forge identity

**Shipped 2026-08-20.** Full breakdown in `docs/roadmaps/29-the-forge-identity.md`. It settles the two
questions the scoping pass left open, and one of them dissolves the other exactly as that
note predicted.

**Which credential: a GitHub App, and two tokens split by what they act AS.** A
user-to-server token for anything acting as the USER — designs, commits, PRs — because a
commit has to say the user wrote it, which is Phase 16's authored history translated rather
than dropped, and an installation token authors as a bot. An installation token for what the
App does alone: Checks, webhooks, neither of which has a consumer yet.

An App rather than the OAuth App we had, and the deciding argument is the permission prompt:
an OAuth App writing to a private repository needs `repo`, which grants **every** repository
the user can reach. An App is installed per repository and the user chooses.

**What backs the KV layer: nothing, because nothing needs it.** The reason the arc gave was
"App refresh tokens", and the token rides the encrypted JWT instead — already
`strategy: "jwt"`, already server-only (this app has no `SessionProvider` and no
`useSession` anywhere), already durable across deploys. The other two reasons are real and
belong to later phases. **Phase 29 was M and is S.**

**Both gate questions were answered the same day**, and they turned on one checked fact:
GitHub lists `POST /user/repos` as `administration` · write · **UAT only**. So an App can
create the draft repository — as the user, which vindicates the token split — and the
permission it costs reads as "can create and delete your repositories", the alarming prompt
an App was chosen to avoid. **KZKT never creates a repository**; the user picks or makes one,
and the App asks for `contents: write` alone. Shape A is amended in `docs/evidence/git-native.md`.

That made zero repository grants the NORMAL first state rather than an edge case, so the
empty state is the onboarding screen. And it surfaced the risk upstream of both: sign in →
install → choose repositories → New design → canvas puts a permissions dance in front of the
thing that makes the product good. **A signed-in user now reaches the canvas immediately**,
on a design that lives in the browser session until "Save to a repository" gives it a home —
which needs no invariant-12 change, because that invariant's own test asks whether the tool
works across a reload with no account and both halves fail here. It is not the local-only
mode Phase 9 killed, and the milestone says why at length, because from a distance they look
alike.

The refresh rules live in `git-provider-identity.ts` rather than in the `jwt` callback, because
`tests/stubs/auth.ts` replaces `@/shared/infra/auth` wholesale — anything with a decision in
it written there is untestable by construction.

A mutation survived and was worth chasing: removing the absent-expiry guard from `isStale`
left every test passing, because `undefined - 60000` is `NaN` and `NaN <= now` is false. The
behaviour was right by accident. `isStale` is three refusals now rather than one expression
that happened to work, and the test says plainly that it pins the behaviour and cannot pin
the guard.
