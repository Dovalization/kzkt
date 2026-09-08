# Phase 30 — the provider port, and a repo you can read

The first phase where a design in somebody's repository is a thing KZKT can open. A port with
one adapter behind it, read-only, and the installation step that makes a connection able to
see a repository at all.

## Status

**Scoped and built 2026-08-20.** Sixth slice of the arc in `docs/evidence/git-native.md`, and the first
that talks to a provider's API.

**One thing the phase could not verify and does not claim to have**: the GitHub adapter has
never run against GitHub. Every pure module is tested and mutation-checked, the pages and their
refusals are verified in the running app, and the HTTP layer is exercised only against a dead
credential — which proves the failure paths and nothing about the success ones. A test of the
adapter against a mocked `fetch` would prove that our mock matches our code rather than that our
code matches GitHub, so it was not written. First contact with a real installation is where the
response shapes get confirmed.

Re-scoped rather than scoped: `docs/evidence/scope-repo-connect.md` is the investigator note
behind it, written 2026-08-19 against the tree at `e9f3d4e`. **Four of its eight recorded
contradictions are dead**, killed by phases that landed after it was written, and the section
below says which and why — because a note that is half-true is worse than one that is old, and
somebody will read it.

## What this is

Three capabilities, in the order a user meets them.

1. **A connection reaches `repos`.** Phase 29.5 leaves a GitHub connection at `identity`,
   because OAuth authorises and INSTALLATION grants, and only the first happens at sign-in.
   This phase builds the second consent.
2. **A repository is something you can look inside.** List what the installation can see, walk
   a tree, find the designs in it.
3. **A design in a repository opens on the canvas**, parsed through Phase 19's format, and is
   read-only because nothing here can write.

## What this is not

**Not writes.** No commit, no branch, no repository creation. `writeCommit` is Phase 31's, and
it is the member that makes the port's shape matter most — so it is NAMED here and not
implemented, for the reason `docs/evidence/scope-repo-connect.md` §2 gives: an interface with
unimplemented members is worse than a small one.

**Not the design list.** A repo-backed design does not become a row beside your Postgres
designs. See "No merged list" below — that needs an index cache, the cache needs an
invalidation signal, and the signal is webhooks, which is Phase 32's.

**Not migration.** Nothing moves out of Postgres. That is the phase the arc calls
out-of-Postgres, and it is a precondition of the demolition rather than part of this.

**Not the installation token.** Still no consumer. This phase runs entirely on the user access
token Phase 29.5 already holds — see below, because that is the question the note said had to
be answered before starting and it has answered itself.

**Not GitLab.** The port exists so a second adapter is possible. Writing one is Phase 43.

## Settled at scoping

### The token question closed itself, and with it two of the note's contradictions

`scope-repo-connect.md` §4.3 said the direction of a dependency turned on an unmade decision:
installation tokens need no store, user access tokens do, and "answer this before sequencing".

**Answered by Phase 29, and the answer is the user access token.** It rides the session JWT,
there is no KV layer and there is not going to be one until header size argues for it
(`docs/roadmaps/29.5-a-second-git-provider.md`). So this phase depends on no store it does not already have, and
§4.3 is closed.

§4.2 — "the App cannot create the repository it is meant to be installed on" — is closed
differently: **KZKT does not create repositories**, reopened 2026-08-20 and deferred to Phase
31 (`docs/roadmaps/29-the-forge-identity.md`). The three-hop onboarding the note worried about is two hops here,
and the second one is the installation below.

§4.4 — magic-link accounts stranded with no provider identity — was Phase 25's, and it shipped
with `allowDangerousEmailAccountLinking` in the same commit that retired the link.

And §1's premise is gone entirely. It opens "the GitHub identity that exists is OAuth sign-in,
and it is not an App installation", describing a provider with no `authorization` block and an
`Account.access_token` column nothing reads. Phases 29 and 29.5 replaced all of it: scopes are
declared, the credential lives on the JWT, and there is a connection set keyed by provider and
host.

### A connection reaches `repos` by installing, and that is step 0

This is the question `docs/roadmaps/29.5-a-second-git-provider.md` left open and handed forward. It is this phase's
first step because nothing else works without it: **a GitHub App user access token can only see
repositories the App is installed on**, so an `identity` connection can authenticate and list
nothing.

The flow is a redirect out and back, to
`https://<host>/apps/<slug>/installations/new`, which needs the App's slug in the environment.
A self-hosted Enterprise Server serves the same path on its own host, which is why the
connection's host is what builds the URL rather than a constant.

**The capability is derived, not recorded on the way back.** GitHub sends the user to a Setup
URL with `installation_id` and `setup_action` in the query, and trusting that would be trusting
a query string — the same mistake the connect flow's `state` exists to prevent. Instead:
`GET /user/installations` with the user's own token is the truth, it is a call this phase needs
anyway for the repository list, and **a connection is `repos` exactly when that call returns an
installation with at least one repository.** Nothing to keep in step, and no way for the flag
and the fact to disagree.

The cost is a request. It is paid on the connections page and when a repository list is opened,
not on every render.

### Where the port lives, and the dead glob it revives

**`src/git-provider/`, a fenced context, with the adapters under `src/git-provider/storage/`.**

The pure half is app-side rather than engine, and the argument is `board/`'s: `board/` is pure
and fenced and stays out of `packages/kzkt/` because **a CLI has no camera**. A CLI has no
provider either — `kzkt check` reads the disk it was pointed at. Putting the port in the
package would make the engine depend on a concept its only other consumer cannot use.

The adapter placement is worth one paragraph because it turns up a real oddity. The fence
exempts `src/*/storage/**`, and **that glob currently matches nothing**: since Phase 22 the
app's storage is `src/storage/design/` and `src/storage/scenario/`, which is `src/storage/`,
not `src/<context>/storage/`. `CLAUDE.md` is explicit that a glob whose subject stopped
existing should be deleted, "because a glob that matches nothing enforces nothing, silently".
So this phase either revives it or removes it, and doing neither is the one wrong answer.

Recommendation: **revive it.** `src/git-provider/storage/github/` is a context whose outward
edge is genuinely its own, the exemption pattern already describes exactly that shape, and the
alternative is worse in a specific way. That alternative — `src/storage/git-provider/` — reads
as "storage OF git providers", where `src/storage/design/` reads as "storage of designs"; and
the honest version of it, a second backend under `src/storage/design/`, is wrong today because
the port is not only a design store. It is identity, installations and trees as well.

`src/git-provider/**/*.ts` joins the fence's `files` array **in the same commit that creates
the folder**, with a deliberate violation to prove it bites — which is the convention
`eslint.config.ts` states about itself and which this is the first chance in a while to honour.

One thing the fence cannot see, so it is a review rule and is written here: `fetch` is a global
rather than a package import, so **the fence cannot stop a pure module calling it.** Anything
above `storage/` that reaches the network is a purity violation with no lint behind it.

### No new Postgres column, and no merged design list

The note's Phase A said "the design list grows a second kind of row". Declined, for two
reasons that point the same way.

**A merged list needs an index cache.** Listing repo-backed designs means a tree call per
repository plus a read per candidate, on every page load — which is why the arc puts a
rebuildable designs index in a KV layer. There is no KV layer, deliberately, and the cache
would have no invalidation signal until webhooks arrive in Phase 32. Building it here means
building it blind.

**And a pointer column gets deleted three phases later.** Recording `{host, projectPath, path}`
on a `designs` row is a schema migration in a table the arc removes.

So this phase ships a **repository browser**: connections → a repository → the designs found in
it → open one. Two clicks instead of one, honest about where the thing lives, and it needs no
cache, no column and no invalidation story. The Postgres design list is untouched.

### Invariant 12 is untouched, and that is the whole reason this is landable alone

Read-only means nothing durable is written outside Postgres, so the invariant as written — "no
Design data is durable anywhere outside Postgres" — needs no interim clause. `scope-repo-connect.md`
§4.5 is a Phase 31 problem, and naming it here is how it does not get discovered there.

The one wrinkle worth stating: a design opened from a repository is Design data that arrived
from outside Postgres. It is not DURABLE outside anything — it is read into the store and dies
with the tab, exactly like a scenario attempt — so the invariant's own test ("would this let
someone use the tool across a reload without ever having an account?") answers no twice.

### Conditional requests from the first commit, not retrofitted

`readFile` returns an etag and every read sends `If-None-Match`. A GitHub `304` **does not
count against the rate limit**, which is the difference between a browser that can be opened
repeatedly and one that cannot.

This is in the port's return type from the start for the reason `docs/roadmaps/19-the-file-format.md` gives
about source positions: threading a field through every call site afterwards is the expensive
version. Writes are where the budget actually bites — the secondary limit is roughly 500
content-generating requests an hour — and that is Phase 31's to price. What this phase owes it
is a client that already counts.

### Discovery prefilters by name and decides by content

`discoverDesigns` takes `{ path, text }`, so knowing whether a repository holds a design means
reading the file, not just listing it. The tree gives paths in one call; the schema line
decides.

So: **the tree call filters to paths named `design.yaml`, and every match is read.** The name
is a prefilter and never an answer — `discover.ts` is explicit that another tool could own a
file by that name and that the schema line is the only thing that can say. N reads for N
name-matches, which is fine for a designs repository and is a cost worth watching in a
monorepo.

**GitHub's recursive tree call truncates on large repositories and says so in the response.**
Handled, not ignored: a truncated tree is reported as truncated rather than silently listing
fewer designs than exist.

### A file we did not write says so

`docs/roadmaps/19-the-file-format.md` put `meta.writtenBy` in the format and had nothing that could read one.
Reading is when you learn a file is foreign, so the mark ships here — a design whose
`writtenBy` names something else, or whose `schema` version is older than this build's, is
opened with that stated rather than silently normalised.

`writtenBy` and `migratedFrom` are dropped on the way into a `Design` (`document.ts`), so the
mark has to be read off the parsed DOCUMENT, before the model. That is a real ordering
constraint and the reason this is a sentence rather than an afterthought.

## The modules, and what each one owns

```
src/git-provider/
  port.ts             The interface and its types. Pure, fenced.
  repository.ts       { gitProvider, host, projectPath } as a value; parse and print. Pure.
  tree.ts             Tree entries → design candidates; truncation as a state. Pure.
  storage/
    github/
      client.ts       fetch, auth, etags, rate-limit accounting.          server-only
      adapter.ts      GitProviderPort over client.ts.                      server-only
src/app/connections/  gains the install step, and the repository browser
src/components/git-provider/   the browser, and the foreign-file mark
```

**A repository is `{ gitProvider, host, projectPath }`**, three parts rather than the arc's
two. `docs/evidence/git-native.md` says `{ gitProvider, projectPath }` because GitLab projects nest and
`{ owner, repo }` is a GitHub assumption; Phase 29.5 adds the third, because no provider host
is a constant — Enterprise Server and self-managed GitLab are the norm for the customer this
is for.

**The port is constructed from a connection**, not handed a token per call:
`gitProviderFor(connection)` returns a port bound to that credential and that host. One place
knows how a connection becomes a client.

### The interface, read-only

| Member                      | Why it is here                           |
| --------------------------- | ---------------------------------------- |
| `resolveIdentity()`         | who the token belongs to                 |
| `listRepositories()`        | what the installation can see; paginated |
| `listTree(repo, ref)`       | content discovery; carries `truncated`   |
| `readFile(repo, ref, path)` | `{ text, blobSha, etag } \| null`        |
| `headOf(repo, ref)`         | the ref a read was taken at              |

**Named as the port's intended growth, and deliberately not added:** `writeCommit`
(Phase 31 — and it takes a file SET, because three files must land in one commit or a reader
sees a layout referencing nodes that do not exist), `createBranch` (32), `openPullRequest`
(38), `createCheckRun` and `verifyWebhook` (the CI and webhook slices).

## Steps

### Step 0 — a connection that can see a repository

The install redirect, built from the connection's host and the App slug. The capability derived
from `GET /user/installations` rather than from the query string GitHub sends back. The
connections page grows an "Enable repositories" action on an `identity` connection, and stops
offering it once the answer is `repos`.

**Acceptance.** A connection reports `repos` only when an installation with at least one
repository exists — asserted against the derivation, not against a flag somebody set. A user
who installs on zero repositories stays `identity`, which is the honest reading and the one a
recorded flag would get wrong.

### Step 1 — the port and its adapter

`src/git-provider/` with the fence entry and its deliberate violation. The GitHub adapter over
a client that carries etags and rate-limit accounting from the first request. `server-only` on
both leaves, and `client.ts` added to `SERVER_ONLY_MODULES` in `scripts/check-code-style.ts` so
BD002 enforces it.

**Acceptance.** Every pure module in the context is testable with no network, which is the same
claim `reconcile.ts` already makes. A conditional read that answers `304` is proved not to
count against the budget — asserted against the accounting, since the limit itself is GitHub's.

### Step 2 — the designs in a repository

The browser: repositories, then a tree walk, then the candidates read and decided by schema
line. Truncation surfaces as a state rather than a shorter list.

**Acceptance.** A repository holding somebody else's `design.yaml` lists it as nothing at all —
skipped in silence, per `discover.ts` — while a file that CLAIMS to be ours and fails to parse
is reported. Those two outcomes stay separate, which is the property `discover.ts` was built
for and has never had a caller to prove.

### Step 3 — open one

Parse through Phase 19, seed the store `readOnly`, render on the existing canvas. The
foreign-file mark, read off the document before the model.

**Acceptance.** A design opened from a repository solves and draws identically to the same
document opened from Postgres — because it IS the same document, and any difference is a format
round-trip bug this phase is the first thing able to catch. Nothing about it is editable, and
nothing is written anywhere.

## Done when

- A GitHub connection can be upgraded from `identity` to `repos`, and the upgrade is derived
  rather than believed.
- A repository's designs are discoverable by content, with truncation reported.
- A design in a repository opens on the canvas and runs.
- A file we did not write says so.
- Nothing is written to a provider; invariant 12 needs no new clause.
- The port has one adapter and an interface a second one could satisfy.
- `pnpm check`, `pnpm test`, `pnpm test:db`, `pnpm test:stories` green.

## Found while building

### The vocabulary had to move before the context could be fenced

`src/git-provider/` cannot import `@/shared/infra/**` — the fence forbids that layer by name —
and `GitProvider`, `GitProviderHost` and the connection set all lived there. They are pure and
were only in an impure folder by accident of when they were written, so they moved:
`identity.ts`, `config.ts` into the context, `session.ts` and `connect-state.ts` into its
`storage/`.

That is what **revived `src/*/storage/**`**, which had matched nothing since Phase 22. The glob
was the one the gate question asked about and the answer turned out to be use it: the context
now has four modules on its outward edge, which is exactly the shape the exemption describes.

The fence was proved by a deliberate violation the same day, per `eslint.config.ts`'s own rule
about itself.

### Three outcomes were collapsed into one, and the browser found it

`listTree` returned an empty listing on every failure, so a repository that does not exist
rendered identically to one holding no designs — "No designs here", for `nobody/nothing`. It is
the same conflation `docs/roadmaps/29.5-a-second-git-provider.md` refused between an expired connection and an
absent one, made again one phase later.

`listTree` and `headOf` answer `undefined` for "could not read" now, and the page is
`notFound()`. Every non-answer collapses there deliberately — no such repository, no permission,
budget exhausted — because telling a 404 from a 403 for somebody else's repository is the
enumeration oracle this codebase refuses to be everywhere else.

### Two pages disagreed about one fact

`/repositories` derived capability from what the API answered; `/connections` read the value
stored on the token. With an installation revoked, one said "with repository access" while the
other said "no repositories yet".

Both derive now. A page render cannot write a cookie — only a Route Handler or a Server Action
can — so the stored value is still what `/connect/[gitProvider]/installed` writes, and it is a
cheap default rather than the truth. The truth costs one request on a page nobody loads in a
loop, which is what scoping priced.

### A catch-all must be the last segment of a route

So a URL cannot carry two variable-length paths, and a repository path nests (GitLab) while a
design path nests (any depth). One of them leaves the path.

The design file travels as `?path=`, on a route distinguished by a fixed segment —
`/repositories/design/<provider>/<host>/<projectPath>`. It is the one place the convention in
`designs/[id]/page.tsx` bends ("a design is a resource, not a mode"), and the framework decides
it rather than taste.

### The checker's own JSON exemption was dead

ZD001 exempts "the parser helper" at `src/lib/http-json.ts`, and **that file has not existed for
some time** — an exemption whose subject is gone exempts nothing while reading as though it
protects something. Same failure as the fence glob, found the same way: by adding the first new
entry in a long time.

It is `JSON_BOUNDARY_MODULES` now, and the qualification is structural rather than a favour: a
module belongs there only if it hands the body out as `unknown`, so the type system forces its
caller to narrow and the only narrowing tool here is Zod. The client was written with a generic
`get<T>` and an `as T` first, which is exactly the lie the rule exists to catch — it catches it.

## Answered while building

### `resolveIdentity` is not on the port; `headOf` earned its place

The gate question asked whether `resolveIdentity` was decoration. It was: nothing in this phase
reads who the token belongs to, so it is not declared, and Phase 31 adds it with the commit
author that needs it.

`headOf` was heading the same way and now has a caller. The design page shows the commit it read
at, because `HEAD` is a moving target and **a git-native tool that cannot say which version is
on screen has given up the one thing it claims.** It is also the parent Phase 31 commits
against, so the value is the one the write path already needs.

## Open, to answer at the gate

- **Whether the adapter survives contact with GitHub.** It has not run against it. The response
  shapes are parsed narrowly and every failure path is exercised; the success paths are not.
  This is the phase's one unverified claim and it is the first thing to check.
- ~~**What a repository browser costs on a monorepo.**~~ — **mostly answered by Phase 32
  (2026-08-21).** N name-matches meaning N reads is a cost paid on every VISIT only while the
  browser is the way designs are read. With a working tree the tree is walked once, when a
  repository joins the workspace, and every later read is local. What remains is the one-off
  clone cost, which is a different and much easier problem than a per-page-load one.
- ~~**Whether a read-only canvas is a good enough answer, or a trap.**~~ — **answered
  2026-08-21: a trap, and it stops being the destination.** "The workspace is the product", so
  browsing somebody's repository is how you pick one to ADD to a workspace rather than a surface
  you edit in place. This phase's browser survives with that job; `docs/roadmaps/32-the-working-tree.md` records
  the open question of whether repository-backed designs fold into the workspace entirely.
- **Whether `resolveIdentity` earns its place.** It is on the port because the arc's later
  phases want to know who a commit is authored by. Nothing in THIS phase reads it, which is the
  exact smell the port's own rule warns about — add it in 31 with its first caller if it looks
  like decoration by then.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 30 — the provider port, and a repo you can read

The first phase that talks to a provider's API, and therefore the first with an outbound HTTP
client at all — everything before it either went to Postgres through Prisma or sent one email.
So conditional requests, rate-limit accounting and the 403-means-two-things trap all arrived at
once, in one module, so the adapter above it could be about GitHub's shapes rather than about
HTTP.

**Re-scoping first was the right call and half the note was dead.** Four of the eight
contradictions in the investigator note had been killed by phases that landed after it was
written — repo creation, the token store, magic-link accounts, and its entire §1 premise, which
describes a bare OAuth sign-in with an `Account.access_token` column nothing reads. None of that
has been true since Phase 29. The note is marked superseded in part rather than edited, with the
half that still reads true listed, because it is an investigation record and rewriting it would
make it say something it did not.

**The capability is derived, and the difference matters more than it sounds.** GitHub sends the
user back from an installation with `installation_id` and `setup_action` in the query. Acting on
those is acting on a string a browser can type, and it fails in the worse direction: a forged
`setup_action=install` marks a connection usable when it can read nothing, and the user meets
that later as a repository list that is empty for no stated reason. `GET /user/installations` is
the truth, it is the same call the repository list already needs, and a connection is `repos`
exactly when it can see a repository. Installing on zero repositories stays `identity` — the
honest reading, and the one a recorded flag gets wrong.

**A repository browser rather than a merged design list**, which is the decision that kept the
phase small. Listing repo-backed designs beside Postgres ones needs an index cache to be
affordable, the cache needs webhooks to know when to drop an entry, and webhooks are two phases
away — so building it here means building it blind. A pointer column on `designs` would also be
a migration in a table the arc deletes. Two clicks instead of one, no cache, no column, and
nothing written to a provider, so invariant 12 needs no interim clause. That last part is the
whole reason this was landable on its own.

Five things the build found.

**The vocabulary had to move before the context could be fenced.** `src/git-provider/` cannot
import `@/shared/infra/**` — the fence forbids that layer by name — and `GitProvider`, the host
schema and the connection set all lived there. They were pure and were in an impure folder only
by accident of when they were written. Moving them **revived `src/*/storage/**`**, a fence
exemption that has matched nothing since Phase 22 moved storage to `src/storage/`. The gate
question asked whether to revive it or delete it; the context has four modules on its outward
edge, which is exactly the shape the exemption describes, so it lives. Proved with a deliberate
violation the same day, which is what `eslint.config.ts` says about itself and had not been
exercised in a while.

**Three outcomes were collapsed into one, and the browser found it.** `listTree` returned an
empty listing on every failure, so `nobody/nothing` — a repository that does not exist — rendered
"No designs here", identical to an empty one. That is the same conflation Phase 29.5 refused
between an expired connection and an absent one, made again one phase later, by me. It answers
`undefined` for "could not read" now and the page is `notFound()`. Every non-answer collapses
there on purpose: telling a 404 from a 403 for somebody else's repository is the enumeration
oracle this codebase refuses to be everywhere else.

**Two pages disagreed about one fact.** `/repositories` derived capability from the API;
`/connections` read what was stored on the token. Revoke an installation and one says "with
repository access" beside the other saying "no repositories yet". Both derive now — a page render
cannot write a cookie, only a Route Handler or Server Action can, so the stored value stays what
the install callback writes and is a cheap default rather than the truth.

**A catch-all must be the last segment of a route.** So a URL cannot carry two variable-length
paths, and a repository path nests on GitLab while a design path nests at any depth. One of them
leaves the path. The file travels as `?path=` on a route with a fixed segment in front of the
catch-all, and it is the one place the `designs/[id]/page.tsx` convention — a design is a
resource, not a mode — bends, because the framework decides it rather than taste.

**The checker's own JSON exemption was dead.** ZD001 exempts "the parser helper" at
`src/lib/http-json.ts`, and that file has not existed for some time. An exemption whose subject
is gone exempts nothing while reading as though it protects something — the same failure as the
fence glob, found the same way, by adding the first new entry in a long time. It is
`JSON_BOUNDARY_MODULES` now and the qualification is structural rather than a favour: a module
belongs there only if it hands the body out as `unknown`, so the type system forces its caller
to narrow. The client was written with a generic `get<T>` and an `as T` first — nothing had
parsed anything — which is precisely the lie the rule exists to catch, and it caught it.

Two members of the port earned their places differently. **`resolveIdentity` is not declared**:
nothing in this phase reads who the token belongs to, and the port's own rule says a member
added for a caller that does not exist is decoration the second adapter pays for. **`headOf` was
heading the same way and now has a caller** — the design page shows the commit it read at,
because `HEAD` is a moving target and a git-native tool that cannot say which version is on
screen has given up the one thing it claims. It is also the parent Phase 31 will commit against.

Four mutations were run against the pure half and one survived: deleting the `Math.max` that
stops a negative `retry-after` becoming a negative wait. The test that looked like it covered
it covered the other branch — the reset-timestamp path — so the guard on the header path was
unprotected. A negative wait reaching `setTimeout` fires immediately, which is a retry storm
rather than a crash and therefore the kind nobody notices.

**One claim this phase does not make: the adapter has never run against GitHub.** Every pure
module is tested, every failure path is exercised against a dead credential, and the pages and
their refusals are verified in the running app. The success paths are not. A test against a
mocked `fetch` would prove the mock matches the code rather than the code matching GitHub, so it
was not written and the milestone says so at the top rather than in a footnote.

1470 tests and 207 stories. Phase 30 is closed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 30 — the provider port, and a repo you can read

**Shipped 2026-08-20.** Full breakdown in `docs/roadmaps/30-the-provider-port.md`.

The first phase that talks to a provider's API. A GitHub connection can be upgraded from
`identity` to `repos`, a repository's designs are discoverable by content, and one opens on the
canvas read-only, parsed through Phase 19's format.

**Re-scoped before it was built, and half the investigator note was dead.** Four of the eight
contradictions in `docs/evidence/scope-repo-connect.md` had been killed by phases that landed
after it — including its whole §1 premise, which describes a bare OAuth sign-in with an unread
token column. The note is marked superseded in part rather than edited.

**The capability is derived, never believed.** GitHub redirects back from an installation with
`installation_id` and `setup_action` in the query, and acting on those is acting on a string a
browser can type. `GET /user/installations` is the truth, it is the same call the repository
list needs, and a connection is `repos` exactly when it can see a repository. Installing on zero
repositories therefore stays `identity`, which is the honest reading and the one a recorded flag
gets wrong.

**No merged design list and no pointer column.** A repository browser instead: connections → a
repository → the designs in it. A merged list needs an index cache, the cache needs webhooks to
invalidate, and a column in `designs` gets deleted three phases later. Nothing is written to a
provider, so invariant 12 needs no interim clause — which is what makes this landable alone.

Five things the build found. **The vocabulary had to move before the context could be fenced**,
since `src/git-provider/` cannot import `shared/infra` — and that revived `src/*/storage/**`, a
fence exemption matching nothing since Phase 22. **`listTree` collapsed three outcomes into
one**, so a repository that does not exist rendered as one holding no designs; it answers
`undefined` for "could not read" now. **Two pages disagreed about capability** — one derived, one
read the stored value — and both derive now, since a page render cannot write a cookie. **A
catch-all must be the last segment of a route**, so a URL cannot hold both a repository path and
a design path and the file travels as a query. And **ZD001's exemption named
`src/lib/http-json.ts`, a file that has not existed for some time** — the same dead-reference
failure as the glob, found the same way.

The one thing not verified, stated in the milestone rather than glossed: **the adapter has never
run against GitHub.** Every pure module is tested and mutation-checked and every failure path is
exercised against a dead credential; the success paths are not. A test against a mocked `fetch`
would prove the mock matches the code rather than the code matching GitHub, so it was not
written.
