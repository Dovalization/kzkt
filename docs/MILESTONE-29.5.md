# Milestone 29.5 — a second forge, and the flow that connects it

Phase 29 gave the app one forge credential: the one you signed in with. That conflates
**who you are** with **where your work goes**, and the two are different. This phase
separates them — a user has a SET of forge connections. **Signing in connects the forge you
signed in with**, designs are local until one of them is given somewhere to go, and a second
forge is added later without changing who you are.

## Status

**Scoped 2026-08-20.** Not started. Inserted into the arc's spine between 29 and 30, because
Phase 30's forge port would otherwise be built against an assumption that is already known
to be wrong.

## Why it exists, and why now

The motivating case is a real one and it is not exotic: **a repository on GitHub being moved
to GitLab, with both live until the cutover.** That needs one user holding two credentials at
once, and it is the ordinary shape of a migration rather than an edge.

The arc had a GitLab story — Phase 43, "the forge port grows its second adapter" — and it is
a different story. That one is a second adapter for different USERS. This is both adapters
for one user, simultaneously, and no phase covered it.

**Now, because the cost of not doing it compounds.** Phase 30 builds the forge port, 31 the
draft repo, 32 the branch flow. Each would take "the credential" as a singleton, and
un-singletoning three layers after the fact is the retrofit this project has repeatedly paid
to avoid. `docs/GIT-NATIVE.md`'s "Destinations" entry is the model; this is the credential
half of it.

## What this is not

**Not destinations.** A design's home — an origin and its mirrors — is where a design goes,
and nothing reads or writes a repository until Phase 30. Building a `Destination` type here
would be building against no caller, which this project has declined four times in this arc
alone. The model is recorded in `docs/GIT-NATIVE.md`; the types arrive with the code that
uses them.

**Not the mirror write path.** Fast-forward-only mirroring, promotion, and per-destination
sync state all belong to the phase that writes a commit.

**Not GitLab's adapter.** This phase makes the app able to HOLD a GitLab credential. Speaking
GitLab's API is Phase 43.

**Not the installation token.** Still no consumer until Checks.

## Settled at scoping

### A connection is keyed by forge AND host

`github` is not a key. Two connections can both be `gitlab` and be different servers — and
**both can be `github` too**, which is the part it is easy to get wrong. GitHub Enterprise
Server is not `api.github.com`; it answers at `https://<host>/api/v3` on infrastructure the
customer runs. So a host is not a GitLab quirk to be handled once GitLab arrives. It is the
NORM for the enterprise the arc says it is chasing, on either forge, and `api.github.com` is
a default rather than a constant.

So the key is `${forge}:${host}` — `github:github.com`, `gitlab:gitlab.com`,
`gitlab:git.acme.com`. The hosted forges get their canonical host rather than a special case,
because a key whose shape depends on which forge it is, is a key every reader has to think
about.

### Signing in connects that forge, and a connection has a CAPABILITY

**The forge you sign up with is connected from the moment you sign in.** Having logged in
with GitHub, you do not then go and "connect GitHub" — that is asking somebody to say the
same thing twice, and it is the kind of step people read as the product not paying attention.

But connected is not the same as usable, and pretending otherwise would be the mistake this
section exists to avoid. **A GitHub App splits it into two user actions**: OAuth authorises
you (identity), and INSTALLATION grants repository access. They are separate consent screens
on GitHub's side, and only the first happens at sign-in.

So a connection carries a capability:

| Capability | Means                                        | How it is reached             |
| ---------- | -------------------------------------------- | ----------------------------- |
| `identity` | we know who you are on this forge            | signing in, or authorising it |
| `repos`    | we can read and write repositories you chose | installing the App on them    |

Signing in with GitHub yields `identity`. That is enough to be listed, enough to be the
account you are signed in as, and **not** enough to store a design — which is exactly why
zero destinations is a first-class state: your designs are local until you give one somewhere
to go. Upgrading to `repos` happens the first time you want to push, not in front of the
canvas.

This answers Phase 29's other gate question — what a user with no repository grants sees. Not
"GitHub: not connected", which is false and sends them to the wrong action. **"GitHub:
connected, no repositories yet."**

A second connection is added FOR its repositories, so it goes to `repos` directly — there is
no reason to walk somebody through an identity-only step for a forge they are not signing in
with.

**And the two forges reach `repos` differently**, which the port has to absorb rather than
paper over: GitHub grants it by App installation on chosen repositories, GitLab by OAuth
scope on the whole account. That asymmetry is not a wrinkle in our model, it is a real
difference between the products, and the honest consequence is that a GitLab connection is
coarser than a GitHub one and its consent screen says so.

Neither asks for `administration`, because KZKT never creates a repository
(`docs/MILESTONE-29.md`).

### The identity connection cannot be disconnected

One rule on top of the set: **you cannot disconnect the one you signed in with.** Doing so
would leave a session whose identity provider it can no longer talk to — signed in, and
unable to prove to whom. Disconnecting it is signing out, and the UI should say that rather
than offering a button that half-works.

Downgrading it is a different matter and is allowed: revoking the App's repository access
leaves you signed in with an `identity` connection, which is a coherent state and the one
every new user starts in.

### The cookie has room, which was checked rather than assumed

A credential is roughly 250 bytes of JSON. Three connections is under a kilobyte on top of a
session that already carries a user id.

And **Auth.js chunks rather than failing**: `@auth/core`'s cookie writer splits at
`ALLOWED_COOKIE_SIZE - ESTIMATED_EMPTY_COOKIE_SIZE` = 3936 bytes into `authjs.session-token.0`,
`.1` and so on. So there is no cliff at 4KB, only growing request headers.

That means **no cap**, and no KV layer. It also names the pressure point honestly: if
somebody ever holds enough connections for header size to matter, that is the evidence that
brings the KV question back — not caution now. `docs/MILESTONE-29.md` closed that question on
the reasoning that a token rides the session; this widens the claim without changing it.

### Connecting a second forge is not a sign-in, and that is the phase's real work

Auth.js models "link another account" through the adapter's `Account` table, which this arc
deletes. And `signIn(provider)` is the wrong verb regardless: it would REPLACE the identity
rather than add a connection, which is precisely the conflation this phase exists to undo.

So the OAuth round trip is ours:

1. `GET /connect/[forge]` — mints a `state`, stores it in a short-lived signed cookie, and
   redirects to the forge's authorize URL.
2. `GET /connect/[forge]/callback` — checks `state`, exchanges the code for a token, and
   writes the credential into the JWT.

**`state` is not optional and not decorative.** It is the CSRF defence for the whole flow: a
callback without a matching one is an attacker's authorization being written into somebody
else's session. Auth.js does this for its own providers and will not be doing it for ours.

### The credential reaches the JWT through `unstable_update`, and never touches `session`

`NextAuth()` returns `unstable_update`, which triggers the `jwt` callback with
`trigger: "update"` and the payload as `session`. The callback writes into `token.forges` and
returns; the `session` callback — which is what actually gets serialised to a client — does
not copy it. Same rule as Phase 29, one more reason to hold it: a credential must not be one
`SessionProvider` away from a browser.

The foot-gun is worth naming because it is in the types. Passing anything through
`unstable_update` means augmenting `Session`, so `Session` will appear to have a field it
never carries at runtime. The augmentation is an INPUT channel, the `session` callback is the
gate, and both need to say so where somebody adding a field will read it.

### An expired connection is per-forge, and does not cascade

Phase 29's `{ status: "expired" }` already models a dead credential without signing anybody
out. Now it is per connection: a revoked GitLab token must not disturb GitHub, and a design
whose origin is reachable must stay editable while a mirror's credential is dead.

## The shape

```
src/shared/infra/forge-identity.ts   Pure, extended: a keyed SET, and the key's shape.
src/shared/infra/forge-config.ts     Pure: per-forge endpoints and client credentials.
src/shared/infra/forge-session.ts    server-only: refresh, now per forge.
src/app/connect/[forge]/route.ts     The authorize redirect, and the `state` it mints.
src/app/connect/[forge]/callback/    The exchange, and the write into the JWT.
src/components/auth/connections.tsx  What you have connected, and what you can add.
```

## Steps

### Step 0 — one credential becomes a set

`token.forge` → `token.forges`, keyed by `${forge}:${host}`. The refresh rules take a key.
`forge-config.ts` names each forge's authorize, token and API endpoints in one place.

**Acceptance.** Phase 29's fourteen tests still describe the same rules, per connection. A
GitHub credential expiring leaves a GitLab one untouched, asserted rather than assumed.

### Step 1 — the connect flow

The two routes, the `state` cookie, the exchange, the write. Sign-in writes its own
connection through the same shape, so there is one way a connection comes to exist rather
than two that can drift.

**Acceptance.** A callback whose `state` does not match the cookie is refused and writes
nothing — asserted, because it is the one failure in this phase with a security consequence.
A second connection appears in the set without disturbing the first, and without changing who
the session says you are.

### Step 2 — disconnect, and the one you cannot

Removing a connection from the set. The identity connection refuses, and says that signing
out is what it means.

**Acceptance.** Disconnecting a secondary leaves the session valid. Disconnecting the
identity is refused with a message, not a broken session.

### Step 3 — the surface

A list of what is connected, its state, and what can be added. Small, and it is the first
screen that makes the destination model visible to anybody.

**Acceptance.** An expired connection is distinguishable from an absent one, because they
need different actions — reconnect versus connect — and a list that conflates them sends
people to the wrong button.

## Done when

- Signing in with a forge connects it, without asking a second time.
- A signed-in user can hold a GitHub and a GitLab credential at once.
- Connecting the second does not change who they are signed in as.
- A connection with no repository access reads as connected-without-repositories, never as
  absent.
- A dead credential on one forge does not disturb another.
- No credential is on `session`, and no `SessionProvider` could leak one.
- No KV layer, still.

## Open, to answer at the gate

- **Whether `state` should carry the return-to path.** Signing a redirect target into the
  state is convenient and is also how open-redirect bugs are written. The alternative is a
  fixed landing page and a slightly worse flow.
- **What a connection to a self-hosted forge needs beyond a host.** A base URL is not
  obviously enough — an enterprise GitLab behind a VPN is unreachable from a Vercel function
  at all, which `docs/GIT-NATIVE.md` already lists as open and unscoped.
- **Whether a connection should be verified on connect.** Calling `GET /user` once proves the
  token works and costs a request; not calling it means the first failure surfaces during
  something the user cared about.
