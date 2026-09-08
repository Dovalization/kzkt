# Milestone 29.5 — a second Git provider, and the flow that connects it

Phase 29 gave the app one provider credential: the one you signed in with. That conflates
**who you are** with **where your work goes**, and the two are different. This phase
separates them — a user has a SET of provider connections. **Signing in connects the provider you
signed in with**, designs are local until one of them is given somewhere to go, and a second
provider is added later without changing who you are.

## Status

**Scoped and shipped 2026-08-20.** Inserted into the arc's spine between 29 and 30, because
Phase 30's provider port would otherwise be built against an assumption that is already known
to be wrong.

## Why it exists, and why now

The motivating case is a real one and it is not exotic: **a repository on GitHub being moved
to GitLab, with both live until the cutover.** That needs one user holding two credentials at
once, and it is the ordinary shape of a migration rather than an edge.

The arc had a GitLab story — Phase 43, "the provider port grows its second adapter" — and it is
a different story. That one is a second adapter for different USERS. This is both adapters
for one user, simultaneously, and no phase covered it.

**Now, because the cost of not doing it compounds.** Phase 30 builds the provider port, 31 the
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

### A connection is keyed by provider AND host

`github` is not a key. Two connections can both be `gitlab` and be different servers — and
**both can be `github` too**, which is the part it is easy to get wrong. GitHub Enterprise
Server is not `api.github.com`; it answers at `https://<host>/api/v3` on infrastructure the
customer runs. So a host is not a GitLab quirk to be handled once GitLab arrives. It is the
NORM for the enterprise the arc says it is chasing, on either provider, and `api.github.com` is
a default rather than a constant.

So the key is `${provider}:${host}` — `github:github.com`, `gitlab:gitlab.com`,
`gitlab:git.acme.com`. The hosted Git providers get their canonical host rather than a special case,
because a key whose shape depends on which provider it is, is a key every reader has to think
about.

### Signing in connects that provider, and a connection has a CAPABILITY

**The provider you sign up with is connected from the moment you sign in.** Having logged in
with GitHub, you do not then go and "connect GitHub" — that is asking somebody to say the
same thing twice, and it is the kind of step people read as the product not paying attention.

But connected is not the same as usable, and pretending otherwise would be the mistake this
section exists to avoid. **A GitHub App splits it into two user actions**: OAuth authorises
you (identity), and INSTALLATION grants repository access. They are separate consent screens
on GitHub's side, and only the first happens at sign-in.

So a connection carries a capability:

| Capability | Means                                        | How it is reached             |
| ---------- | -------------------------------------------- | ----------------------------- |
| `identity` | we know who you are on this provider         | signing in, or authorising it |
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
no reason to walk somebody through an identity-only step for a provider they are not signing in
with.

**And the two Git providers reach `repos` differently**, which the port has to absorb rather than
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

### Connecting a second provider is not a sign-in, and that is the phase's real work

Auth.js models "link another account" through the adapter's `Account` table, which this arc
deletes. And `signIn(provider)` is the wrong verb regardless: it would REPLACE the identity
rather than add a connection, which is precisely the conflation this phase exists to undo.

So the OAuth round trip is ours:

1. `GET /connect/[provider]` — mints a `state`, stores it in a short-lived signed cookie, and
   redirects to the provider's authorize URL.
2. `GET /connect/[provider]/callback` — checks `state`, exchanges the code for a token, and
   writes the credential into the JWT.

**`state` is not optional and not decorative.** It is the CSRF defence for the whole flow: a
callback without a matching one is an attacker's authorization being written into somebody
else's session. Auth.js does this for its own providers and will not be doing it for ours.

### The credential reaches the JWT through `unstable_update`, and never touches `session`

`NextAuth()` returns `unstable_update`, which triggers the `jwt` callback with
`trigger: "update"` and the payload as `session`. The callback writes into `token.Git providers` and
returns; the `session` callback — which is what actually gets serialised to a client — does
not copy it. Same rule as Phase 29, one more reason to hold it: a credential must not be one
`SessionProvider` away from a browser.

The foot-gun is worth naming because it is in the types. Passing anything through
`unstable_update` means augmenting `Session`, so `Session` will appear to have a field it
never carries at runtime. The augmentation is an INPUT channel, the `session` callback is the
gate, and both need to say so where somebody adding a field will read it.

### An expired connection is per-provider, and does not cascade

Phase 29's `{ status: "expired" }` already models a dead credential without signing anybody
out. Now it is per connection: a revoked GitLab token must not disturb GitHub, and a design
whose origin is reachable must stay editable while a mirror's credential is dead.

## The modules, and what each one owns

```
src/shared/infra/git-provider-identity.ts   Pure: the credential rules, and now a keyed SET.
src/shared/infra/git-provider-config.ts     Pure: per-provider endpoints, scopes, clients.
src/shared/infra/git-provider-session.ts    server-only: refresh and exchange, per provider.
src/shared/infra/connect-state.ts           The signed `state`, and the whole CSRF defence.
src/app/connect/[gitProvider]/route.ts      The authorize redirect, and the `state` it mints.
src/app/connect/[gitProvider]/callback/     The exchange, and the write into the JWT.
src/app/connect/redirects.ts                The two URLs both halves must agree on.
src/app/connections/page.tsx                What is connected, and what can be added.
src/components/auth/connection-list.tsx     The rows, and the one that refuses to go.
src/components/ui/git-provider-icons.tsx    The two marks lucide does not carry.
```

**"Forge" did not survive this phase.** It is the term of art and it is jargon; the concept is
`GitProvider` now, spelled `gitProvider` in code and "Git provider" in prose, never bare —
because Auth.js owns "provider" already. `docs/GIT-NATIVE.md` has the decision and the rule.

## Steps

### Step 0 — one credential becomes a set

`token.provider` → `token.Git providers`, keyed by `${provider}:${host}`. The refresh rules take a key.
`provider-config.ts` names each provider's authorize, token and API endpoints in one place.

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

- Signing in with a provider connects it, without asking a second time.
- A signed-in user can hold a GitHub and a GitLab credential at once.
- Connecting the second does not change who they are signed in as.
- A connection with no repository access reads as connected-without-repositories, never as
  absent.
- A dead credential on one provider does not disturb another.
- No credential is on `session`, and no `SessionProvider` could leak one.
- No KV layer, still.

## Found while building

### A connection set lives on the session, so it dies with the session

Named here rather than discovered later. The set is on the JWT, which is what
`docs/MILESTONE-29.md` decided for one credential and this widens to several. **Signing out
drops every connection**; signing back in re-establishes the one you signed in with, and a
second provider is one click to reconnect.

That is the honest cost of having no store, and the pressure point that would reopen it is
somebody reconnecting often enough to be annoyed — not caution now. It joins header size on
the list of things that would bring the KV question back with evidence attached.

### The schema normalises a host; a connection built in code skips it

`GitProviderHost` lowercases and trims at a PARSE boundary, which is where a host arrives from
a query string. `withConnection` takes a typed object, so nothing parses — and `GitHub.com`
beside `github.com` would have been two connections to one server, with no error anywhere.

Two layers now, each doing one job: the schema REFUSES a host that is really a URL,
`connectionKey` CANONICALISES one that is merely typed differently. Caught by a test written
for the key's shape, not by review.

### A refusal slug spelled two ways shows the user nothing

The route minted `unknown-forge`, the page held copy for `unknown-provider`, and the result is
a redirect that renders no message at all — invisible at runtime, and it survived the rename
that caused it. The slugs are a `ConnectFailure` union now, and the page's copy table is
`Record<ConnectFailure, string>`, so the next mismatch is a build failure. Same trick as
`Tone` in `shared/lib/colours.ts`.

### `revalidatePath` cannot show the result of a session write

Disconnecting worked and the row stayed. `unstable_update` writes a new session cookie onto
the response, while a revalidation re-renders inside that same request — where `auth()` still
reads the cookie the browser SENT. It read as a click that missed.

The caller refreshes after the response instead, which is the first moment the new cookie
exists. The connect callback never had the problem: it redirects, and the browser's next
request carries the new cookie already.

### Base UI warns when a `Button` renders as a link

`nativeButton={false}` is required on the two buttons that are really anchors, or Base UI
warns at runtime that native button semantics were silently dropped. First place in this
codebase to render a `Button` as anything else.

## Answered at the gate

### `state` carries no return-to path

Asked at scoping as a convenience worth considering. Declined, and cheaply: signing a redirect
target into the state is exactly how open-redirect bugs are written, and every refusal in this
flow lands on `/connections` — which is the page that can act on it anyway. The slightly worse
flow costs a user nothing they would notice.

The state carries a nonce and nothing else. The intent — which provider, which host — travels
in the signed cookie, so the provider never learns which server is being connected and the
browser never gets a chance to edit it.

### A self-hosted provider needs a host, and reachability stays open

A base URL is enough for everything this phase does, because every endpoint is built from a
host and nothing here calls an API yet. What is NOT answered, and is not this phase's to
answer: an enterprise GitLab behind a VPN is unreachable from a serverless function at all.
`docs/GIT-NATIVE.md` still lists that as open and unscoped, and it is a deployment-shape
question rather than a credential one.

One thing did change: **GitHub Enterprise Server is self-hosted too**, answering at
`https://<host>/api/v3`. The arc had filed reachability as a GitLab problem. It is not, and
`api.github.com` is a default rather than a constant — asserted in `git-provider-config.test.ts`.

### A connection is not verified on connect

Declined for now. `GET /user` would prove the token works and costs a request on a path where
the user is already waiting on a redirect chain — and it would prove it about a token nothing
reads until Phase 30. Re-ask when there is a consumer: the first API call the port makes is a
better place to learn a credential is dead, because it can say what failed.

## Still open

- ~~**How a GitHub connection reaches `repos`.**~~ — **answered by Phase 30, as this note
  predicted.** The install link belonged to the phase that had something to install for, and
  it landed there: `installUrl` is built in `git-provider/install.ts` and rendered by
  `/connections`.
- ~~**Whether GitLab's `write_repository` is the right ask.**~~ — **yes, and Phase 39.5 is what
  settled it.** The question was whether the narrow scope would do, since it grants
  git-over-https push and not the REST Repository Files API. It does, because **nothing writes
  through REST any more**: 39.5 made the working copy a real clone, so a commit is a packfile
  over the same protocol on both providers, and `GitProviderPort` is down to
  `listRepositories`. The Phase 43 question this note reserved — whether the two adapters need
  different answers — does not arise, because there is one method and git answers the rest.
