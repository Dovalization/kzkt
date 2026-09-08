# Phase 38 — one address for a design

Every design moves under `/designs`, the word "workspace" leaves the URLs, and a design's
address stops being a query string.

## Status

**Closed 2026-08-26.** Every address resolves, verified in a browser: `/designs`, a host, a
repository, a repo-backed design on the canvas, and a local repository. `pnpm check`,
`pnpm test` and `pnpm test:stories` all pass.

**The shape changed once during the build**, and for the better — see "`repositories/` went too".

**Reopened 2026-08-27, and the milestone is the right place for it.** The address named the
repository and the file and not the VERSION, which is a third of a design's identity in a
git-native tool. See "The branch joins the address" below.

## Why now

Three route families answer the same question and none of them says so.

```
/workspace/<repositoryId>?design=orders-write-path
/repositories/design/github/github.com/Dovalization/test-kzkt-repo?design=systems/checkout
/import
```

The first is named after the mechanism rather than the thing — a workspace is how a design is
stored, not what it is — and it collides with `components/canvas/workspace.tsx`, which is the
board frame and unrelated. The second spells `design` twice and carries `github/github.com`,
which is one fact written as two segments. Both put the design's identity in a query while the
repository's is in the path, so the two halves of one address are in different parts of the URL.

Phase 35 left one kind of design. This gives it one kind of address.

## One address per design, and the table that maps them — decided 2026-08-26

| What                    | Address                                                             |
| ----------------------- | ------------------------------------------------------------------- |
| What this browser holds | `/designs`                                                          |
| A local repository      | `/designs/local/<repositoryId>`                                     |
| A local design          | `/designs/local/<repositoryId>/<design>`                            |
| A server                | `/designs/<host>`                                                   |
| A repository            | `/designs/<host>/<projectPath>`                                     |
| A design in one         | `/designs/<host>/<projectPath>/-/<design>`                          |
| Import                  | `/designs/import`                                                   |
| Scenarios               | `/scenarios`, `/scenarios/<id>` — **outside `/designs`, unchanged** |

### `repositories/` went too, and that was decided mid-build

The scope had `/designs/repositories/<host>/<projectPath>`, with the cross-host repository
browser at `/designs/repositories`. Asked whether the segment earned its place, the answer turned
out to be **no, and the reason is a property worth naming: every prefix of a design's URL is a
page.**

```
/designs/github.com/Dovalization/test-kzkt-repo/-/systems/checkout   a design
/designs/github.com/Dovalization/test-kzkt-repo                      its repository
/designs/github.com                                                  that server's repositories
/designs                                                             this browser, and every server
```

A `repositories/` segment sat in the middle of that chain and broke it —
`/designs/repositories/github.com` was not a page and never could be, because a project path is
two-or-more segments. Removing it costs one new page (`/designs/<host>`) and buys a URL a person
can truncate.

**The cross-host browser did not survive, and is not missed.** It fanned out a provider call per
connection before anything rendered. `/designs` names the servers instead — connections come off
the JWT, so that page asks nobody anything — and `/designs/<host>` asks exactly one. With more
than one connection that is one extra click, in exchange for a root page that costs no network.

**Two reserved words**, `local` and `import`. Next resolves a static segment ahead of a catch-all,
so both win on their own; a Git server literally named one of them would be unreachable, and a
hostname with a dot in it — which every real one has — cannot collide.

### `/-/`, and why a separator is needed at all

**Next requires a catch-all to be the last segment of a route.** A project path is two or more
segments and nests arbitrarily on GitLab; a design name nests at any depth. Two variable-length
paths cannot both be route segments, which is the constraint that put `?design=` there in the
first place — `docs/roadmaps/30-the-provider-port.md` records it as the one place "a design is a resource, not a
mode" bends.

So a design in a repository is one catch-all with a separator inside it, and the separator is
**GitLab's own**: `/-/` is what `gitlab.com/group/project/-/blob/main/file` uses, for exactly
this reason. A convention the audience has already read beats one invented here. `/design/`
was the alternative and repeats a word the path already starts with.

**The first `-` segment wins**, which is also GitLab's rule. A repository whose last segment is
literally `-` is therefore unaddressable, and that is the trade GitLab makes too.

### The provider comes off the host

`github/github.com` becomes `github.com`. The provider is resolved by finding the connection
whose host matches — `connectionKey` is `provider:host`, and a host serves one provider.
`connectionByHost` is the lookup.

This makes the route the repository's own URL minus the scheme, which
`repositoryUrl` already computes as `https://${host}/${projectPath}`. The address a user sees in
KZKT is the address they see on GitHub.

**The cost is stated rather than hidden:** a host with no connection 404s instead of being
parseable from the URL alone. That is the same answer the app already gives for a repository the
installation cannot reach.

## Steps

### Step 0 — the address, as a pure pair — **done**

`designAddressSegments` and `parseDesignAddress`, formatter and parser, tested as exact inverses
over the corpus of shapes: `github.com/owner/repo`, a GitLab nested group, a nested design name,
and every malformed case that must be rejected rather than guessed at.

Pure and dependency-free, because it is the one piece where being wrong is silent — a parser that
mis-splits produces a plausible repository that is not the one asked for.

**A three-depth UNION rather than optional fields**, which the `/designs/<host>` decision made
necessary and better: two of the four combinations of `{projectPath?, design?}` are nonsense — a
design with no repository, a project path with no host — and a shape that cannot express them
needs no test proving it rejects them.

**Acceptance, met.** Sixteen tests: the round-trip property for every valid shape, and refusals
for `owner` alone, a bare `-`, an empty design, a one-segment path, a URL where a hostname
belongs. **Four mutations were run against it** — `indexOf`→`lastIndexOf`, dropping the
empty-design guard, an off-by-one slice, and skipping host validation — and all four were killed.

### Steps 1 and 2 — `sceneHref`, and the routes move — **done, together**

The type system named every call site the moment `sceneHref` changed shape, which is why these
landed as one commit rather than a broken app for one of them. Seven route trees became five,
and the two provider/host trees collapsed into one catch-all with three depths.

**Acceptance, met.** Every address resolves, checked in a browser: a repo-backed design opens with
its branch and short oid, and the repository page walks up to its host.

**One test had gone quiet rather than failed.** `repository-binding.test.tsx` mocked
`@/app/repositories/actions`, and the component now imports `@/app/designs/repository-actions` —
the mock stopped intercepting, and nine tests failed loudly. That is the good version of this
failure mode; a `vi.mock` on a path nothing imports is otherwise silent.

### Step 3 — the local repository page — **done**

`/designs/local/<repositoryId>` had no equivalent, so a local design was addressable only in full,
which made it reachable exactly once — at the moment you created one. It is now the local mirror
of a repository's design list.

**Words rather than a 404 when the repository is not held.** Only the client can know: the server
never learns whether a local repository exists, so a 404 would have to be rendered after mount
anyway, and words can say WHY — a cleared profile is the ordinary cause and is not a broken link.

Three stories, and a mutation confirming the nested-name assertion bites: encoding a design name
as one segment rather than per-segment fails two of them, which is the bug that would make
`systems/checkout` unaddressable.

### Step 4 — the word leaves the copy — **done**

"Workspace" as a heading and a page title, and a second "Repositories" entry in the account menu
that pointed at a page which no longer exists.

`src/workspace/**` keeps its name and so does `kzkt-workspace-<accountId>`: the context is the
git-in-the-browser mechanism, which is what the word is accurate for, and renaming the IndexedDB
prefix orphans every local design — the hazard Phase 36 spent a step avoiding. The collision with
`components/canvas/workspace.tsx`, which is the board frame, is resolved by the word leaving the
routes rather than by renaming either.

## What this is not

**Not a merge of the two lists.** `/designs` and `/designs/repositories` answer different
questions — what this browser holds, and what a provider has. `docs/roadmaps/30-the-provider-port.md` declined
merging them because a merged list needs an index cache and the webhooks to invalidate it, and
that reason is untouched. They sit under one prefix; they are still two pages.

**Not a redirect layer.** The old addresses stop working. Nothing has been shared, no design has
a stable public URL yet, and a redirect table is a thing to maintain for a reader who does not
exist.

## Answered at the gate, 2026-08-26

### Whether `/designs` is the menu's one design entry point — **yes**

The account menu had "Workspace" and "Repositories" as two entries pointing at two pages. With the
cross-host browser folded in, there is one page and one entry. `/` keeps its cards, because that
page is about describing the product rather than navigating it.

The install callback also changed target: it lands on `/designs/<host>` now rather than a
cross-host list, because the repositories the user just picked on GitHub's consent screen are
exactly what that page is about.

### Where `parseDesignAddress` belongs — **`git-provider/`, with the identity it parses**

Beside `repositoryKey`, `repositoryUrl` and `repositoryName`, which are the other three ways a
repository gets written down. `sceneHref` imports the formatter and does the percent-encoding,
which is the one thing that genuinely belongs to the URL layer — a parser is handed segments Next
has already decoded, so a pair that encoded on one side only could not be round-tripped, and the
round trip is the test that matters.

## The branch joins the address — reopened 2026-08-27

**The address was incomplete and the milestone did not notice.** `/designs/local/<id>/<design>`
names where a design lives and which file it is, and says nothing about which commit is on
screen. In a tool whose whole claim is that a design is a file in a git repository, that is the
third of its identity that git exists to provide — and the consequence was concrete: two people
opening the same link saw different designs, because the answer came from whatever the working
copy's HEAD happened to be.

### The rule

`?branch=scale-up` says which branch the canvas is on. **Omitting it is `main`** — one view, one
address, so `?branch=main` is never written. Switching or creating a branch rewrites the URL;
`IMPLIED_BRANCH` in `branch-address.ts` is the one place that spelling lives.

### What it costs, and where that is paid

HEAD stops being the authority, so something has to reconcile the address with the working copy.
`ensureOnBranch` is that something and it answers with WHY rather than a boolean, because the
three failures want three different consequences:

| It found                    | What happens                                    |
| --------------------------- | ----------------------------------------------- |
| the branch it is already on | nothing                                         |
| a branch that is not there  | the default branch, a toast, and a stripped URL |
| **uncommitted work**        | it stays put and says so                        |

The third is the one that matters. A checkout rewrites the files, so honouring the address there
would discard uncommitted work to satisfy a query string — the canvas stays where the work is,
and the panel still says which branch that actually is.

**A bad branch falls back rather than 404ing**, on both routes. A link outliving the branch it
named is ordinary — merged, deleted, the design moved off it — and "this page could not be found"
sends somebody looking for a page rather than for a branch. The remote route re-reads at the
default and renders `BranchNotice`; the local one toasts inline. The two failures a repo-backed
design can have — no such branch, and that branch does not hold this design — are deliberately
ONE case: same answer, same fix, and distinguishing them costs a round trip to word a toast.

### The remembered branch, and why it is not in the URL's meaning

The last branch per design is kept in `localStorage`. **It rides on the LINKS into a design**,
not on how a bare address is read — `DesignLink` appends `?branch=` when it remembers something
other than the default. Consulting it at the destination instead would break the rule above: the
same URL would open different designs for two people and tell both of them it was the default.

`useSyncExternalStore` rather than an effect, because `localStorage` does not exist on the server
and a href differing between the two renders is a hydration mismatch. Its server snapshot is the
plain link, which is correct until the browser can say otherwise.

**Invariant 12 is untouched, and the test is what settles it.** A branch name is a POINTER; the
branch and everything in it live in the repository, and clearing this store loses nothing but a
convenience. It could not let somebody use the tool across a reload with no account — every route
is gated, and a branch name on its own draws nothing. Same category as which panel is open.

### Two defects the remote verification found

**The default branch was assumed to be `main`.** `IMPLIED_BRANCH` was that literal — true for
every local repository, since `initRepository` starts them there, and false for any remote whose
default is something else. On a repository defaulting to `sale-prep-2026`, switching to its `main`
stripped the query and the stripped URL reopened at `sale-prep-2026`: the address named one branch
and the canvas drew another. It also protected the wrong branch from deletion. `RemoteHome`
carries `defaultBranch` now and `impliedBranch(home)` is what reads it.

That turned the memory inside out, for the better. `useBranchAddress` **forgets rather than
storing the default**, so a stored value always means "not the default" — which is what lets
`DesignLink` build a correct link from a repository row that has no idea what the default is.

**And a remote-backed working copy ignored the address entirely.** `openWorkingCopy` returns early
when the clone already has commits, so it stayed on whatever branch it was last left on. The
design still rendered consistently — the binding adopts the tree's own file — so the bar and the
canvas agreed with each other and BOTH disagreed with the URL. `reconcile` is gated on being on
`openedAt`, so it silently did nothing as well.

`arriveAt` settles the branch before reconciling: check out one this copy has, create one it does
not and give it the remote's bytes as a snapshot commit, and keep the branch when the tree is
dirty — saying so, because the URL then names a branch the canvas is not on.

**One pinned test inverted, and the property it was written for did not.** It asserted that a copy
left on a local branch stays there, from a browser-found bug where the default branch's files were
written over somebody's branch. That contamination is still impossible — it is prevented by
checking out FIRST rather than by declining to act — and the test now pins the address winning
while `sale-prep` keeps its commit and takes none of the remote's bytes. Mutation-checked by
removing `arriveAt`.

### A local-only branch is a real place to be, and the server said otherwise

**Switching to a branch made in this browser bounced straight back to the default**, with "no
design on it". The address is resolved server-side, the server can only ask the provider, and a
branch nobody has pushed is invisible to it — so the one thing the working copy is FOR was the
one thing the resolution could not see.

The fix is a division of labour rather than a special case. **The page reports what it could not
read; the working copy turns that into a verdict.** `RemoteHome.unresolvedBranch` carries the
name, the page reads the default's bytes so there is something to seed with, and `arriveAt` aims
at what was asked for. Only when the working copy has no such branch either does it become
`unknownBranch`, which is what the toast and the URL correction are built from.

`BranchNotice` moved with it — from a server-rendered component the page decided to mount, to one
that reads the binding. It is the same pair of effects and a different authority.

**`branch` on `RemoteHome` therefore means "where the SEED came from"**, which is not always where
the canvas ends up, and the field says so.

### Acceptance

Six tests in `tests/workspace/branches.test.ts` over `ensureOnBranch` and the start point, two of
them mutation-checked — ignoring the start point, and removing the dirty guard, each fail one.
The round trip verified in a browser: create a branch and the URL gains `?branch=`; switch to
main and it loses it; `?branch=does-not-exist` toasts, strips the query and opens main; the
design list carries the remembered branch on one link and leaves the others clean.

**Verified against a real repository**, `Dovalization/test-kzkt-repo`, which is what turned up both
defects above: the header names the repository and links out, `main` is deletable there while its
actual default is not, switching to `sale-prep-2026` writes the query and a reload holds it, and
`?branch=no-such-branch` strips the query, toasts and opens the default.

## The cross-host browser comes back — reversed 2026-08-28

**What this milestone said**, in "`repositories/` went too":

> **The cross-host browser did not survive, and is not missed.** It fanned out a provider call per
> connection before anything rendered. `/designs` names the servers instead — connections come off
> the JWT, so that page asks nobody anything — and `/designs/<host>` asks exactly one.

**Reversed, and the clause that did it is "before anything rendered".** The objection was never to
the number of calls; it was that they all had to finish before the page appeared. That page had no
Suspense boundaries — nothing on this route did until 2026-08-28. `/designs` now renders a section
per connection, each behind its own boundary, so the page arrives at once and every host's list
fills in separately. One slow provider delays its own section and nothing else.

**What it buys, counted rather than asserted.** The host page's entire contribution was one list
from one call — `readConnectionRepositories`, plus the starter offer. With a single connection it
was a page with nothing else on it, and reaching a repository meant naming a server and then
picking it. A design you have opened before was already one click from `/designs`; any repository
on a connected host is now one as well, and a design in a repository you have never opened is two
rather than three.

**`/designs/<host>` stays**, and not only out of caution. Truncating `/designs/<host>/<path>` has to
land somewhere, which is the property this milestone exists to protect; and a host with two hundred
repositories deserves a page with room for them. What changed is that it stopped being the only way
through — the section heading on `/designs` is the link to it.

**What is NOT flattened, deliberately.** The designs inside a repository stay on the repository's
own page. Since Phase 39.5 they come from a clone, so listing them here would clone every
repository a person might open — 853 ms and 36 KB each, spent on the ones they do not. Two clicks
is the honest floor for a repository this browser has never seen.

**The duplication is accepted and named**: the same list renders on `/designs` and on the host page,
through the same component reading the same call. Two renderings of one thing rather than two
sources of it.

## Splitting the canvas off the address — asked and declined, 2026-08-28

**The question.** `designs/[...address]` serves a host, a repository and the canvas from one file,
so a Next `layout.tsx` there cannot own the browse chrome without also putting it on the board.
Giving the canvas its own prefix — `/design/…` beside `/designs/…` — would let layouts own the
header for every browse page. Is losing truncation worth that?

**Declined, and the measurement is what settled it rather than the principle.**

**What layouts would buy is one real thing, and it is small today.** Measured: navigating
`/designs` → `/designs/<host>` tears the header's DOM node down and rebuilds it, so the account
panel re-renders and re-transfers on every menu hop. A shared layout would persist it. But the
header is stateless, so nothing user-visible breaks — no flicker, no lost focus, no dropdown
closing. It is wasted work, not a defect.

**What the split would buy is LESS than it appears**, which is the part worth writing down. It does
not remove the catch-all or `/-/`. A design name nests as freely as a project path does —
`local/[...design]` joins its segments for exactly that reason — so `/design/<host>/a/b/c` is still
"repository `a/b`, design `c`" or "repository `a/b/c`", and the separator is still required. The
split separates the canvas from the browse pages and nothing else.

**And truncation would get worse than "one hop shorter".** Today stripping `/-/<design>` lands on
the repository. Afterwards it would land on `/design/<host>/<path>`, which is not a route, and
recovering means EDITING `design` to `designs` rather than deleting from the end. A redirect could
paper over it — at the cost of a route that exists to preserve a property the change just broke.

So the trade is a documented, user-facing property against an internal inefficiency in stateless
chrome. `components/ui/page-shell.tsx` holds the shape instead, and says why it is not a layout.

**What would reopen this.** Any of:

- **The header gains state** — a search field, a command palette, a menu that should survive
  navigation. Then the remount is a visible defect rather than waste, and this is worth paying for.
- **The account panel's re-render becomes measurable latency** on menu navigation.
- **Something else forces the scheme open**, such as a `/design` prefix wanted for sharing. Then
  layouts come along for free and cost nothing extra.

**And there is a path that needs no address change**, if the remount starts to matter first: a
layout inside a dynamic segment DOES receive `params`, so `designs/[...address]/layout.tsx` can
branch on the depth — the shell for a host or a repository, bare `children` for the canvas — with a
route group covering the four flat pages. It is two mechanisms rather than one, and
`designs/local/[repositoryId]` has the same shape and needs the same treatment. Cheaper than an
address change, and worth preferring to one.

## Left undone, deliberately

**No redirect layer.** The old addresses stop working. Nothing has been shared, no design has a
stable public URL, and a redirect table is a thing to maintain for a reader who does not exist.

**`/designs/<host>` does not exist for a host you have not connected**, which means a link
somebody pastes 404s rather than offering to connect that server. That is the same answer an
unreachable repository already gets, and making it an offer is a sign-up flow rather than a
routing decision.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 38 — one address for a design, and a URL you can truncate

Three route families answered the same question and none of them said so.

```
/workspace/<repositoryId>?design=orders-write-path
/repositories/design/github/github.com/Dovalization/test-kzkt-repo?design=systems/checkout
/import
```

The first is named after the mechanism rather than the thing — a workspace is how a design is
stored, not what it is — and it collided with `components/canvas/workspace.tsx`, which is the
board frame and unrelated. The second spells `design` twice and carries `github/github.com`,
which is one fact written as two segments. Both put the design's identity in a query while the
repository's is in the path, so the two halves of one address lived in different parts of the URL.

Phase 35 left one kind of design. This gives it one kind of address.

#### The constraint that shapes all of it

**Next requires a catch-all to be the last segment of a route.** A project path is two or more
segments and nests arbitrarily on GitLab; a design name nests at any depth. Two variable-length
paths cannot both be route segments — which is not a preference and not a thing that can be
designed around. It is why `?design=` existed at all: `docs/roadmaps/30-the-provider-port.md` records it as the one
place "a design is a resource, not a mode" bends.

So making the design a real route means putting a separator inside one catch-all, and the choice
is which token. `/-/` is GitLab's, at exactly this boundary, for exactly this reason —
`gitlab.com/group/project/-/blob/main/file`. Borrowing a convention the audience has already read
beat inventing one, and `/design/` repeats a word the path now starts with. The cost is GitLab's
too: the FIRST `-` wins, so a repository whose last segment is literally `-` is unaddressable,
which is why GitLab reserves the name.

#### The shape changed mid-build, and the question that changed it

The plan had `/designs/repositories/<host>/<projectPath>/-/<design>`. Asked whether that segment
earned its place, the answer was no — and finding out why produced the property the whole scheme
now rests on.

**Every prefix of a design's URL is a page.**

```
/designs/github.com/Dovalization/test-kzkt-repo/-/systems/checkout   a design
/designs/github.com/Dovalization/test-kzkt-repo                      its repository
/designs/github.com                                                  that server's repositories
/designs                                                             this browser, and every server
```

A `repositories/` segment sat in the middle of that chain and broke it.
`/designs/repositories/github.com` was not a page and never could be, because a project path is
two-or-more segments — so deleting a chunk off the end of the URL, which is a thing people
actually do, landed on a 404 in the middle.

Removing it cost one new page and killed another. `/designs/<host>` is new. The cross-host
repository browser is gone, and is not missed: it fanned out a provider call per connection before
anything rendered, where `/designs` now names the servers straight off the JWT and asks nobody
anything. With more than one connection that is one extra click, in exchange for a root page that
costs no network at all.

Two reserved words fall out of it, `local` and `import`. Next resolves a static segment ahead of a
catch-all so both win on their own; a Git server literally named one of them would be unreachable,
and a hostname with a dot in it — which every real one has — cannot collide.

#### The provider came off the host

`github/github.com` became `github.com`, and the provider is now resolved by finding the
connection whose host matches. A host serves one provider, so this is a lookup rather than a
choice, and `connectionKey` keying on both is about two connections to the same provider on
different servers.

What the address reads as, after that, is the repository's own URL minus the scheme — which
`repositoryUrl` was already computing for the "see it on GitHub" link. The address a user sees in
KZKT is the address they see on GitHub, which is the kind of thing you cannot design toward
directly; it fell out of removing a segment that was carrying no information.

#### Where the risk actually was

Everything in this phase either compiles or 404s, except one function. A parser that mis-splits an
address produces a plausible repository that is not the one asked for, and nothing on the page
says so.

So `parseDesignAddress` is pure, dependency-free, and a three-depth **union** rather than a record
of optional fields — two of the four combinations of `{projectPath?, design?}` are nonsense, and a
shape that cannot express them needs no test proving it rejects them. Sixteen tests, and then four
mutations run against it: `indexOf`→`lastIndexOf`, dropping the empty-design guard, an off-by-one
slice, and skipping host validation. All four killed. That last part is the only reason the
sixteen mean anything.

#### Two things the tooling caught that a reader would not

**A `vi.mock` on a path nothing imports is silent.** `repository-binding.test.tsx` mocked
`@/app/repositories/actions`; the component now imports `@/app/designs/repository-actions`, so the
mock stopped intercepting. Nine tests failed loudly, which is the good version of this — a mock
that quietly stops applying looks exactly like a passing suite.

**`NX002` wanted a Zod schema on the catch-all's params**, which felt redundant next to
`parseDesignAddress` and is not: the rule is about the boundary, and the address parser is a
second step past it. The schema says the shape Next promised; the parser says what it means.

#### What kept its name

`src/workspace/**` and `kzkt-workspace-<accountId>`. The context is the git-in-the-browser
mechanism, which is what the word is genuinely accurate for, and renaming the IndexedDB prefix
orphans every local design — the hazard Phase 36 spent an entire step avoiding. The collision with
`canvas/workspace.tsx` resolved anyway, by the word leaving the routes rather than by renaming
either of them.

---

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 38 — one address for a design

**Closed 2026-08-26.** Full breakdown in `docs/roadmaps/38-one-address-for-a-design.md`. Every design moved under
`/designs`, the word "workspace" left the URLs, and a design's address stopped being a query
string.

**Three route families answered one question and none of them said so.** `/workspace/<id>?design=`
is named after the mechanism rather than the thing, and collides with `canvas/workspace.tsx`,
which is the board frame. `/repositories/design/github/github.com/<path>?design=` spells `design`
twice and writes one fact as two segments. Both put the design's identity in a query while the
repository's is in the path.

**A design in a repository is addressed the way GitLab addresses one** —
`/designs/github.com/Dovalization/test-kzkt-repo/-/systems/checkout`. The separator is not a
preference: Next requires a catch-all to be a route's last segment, and a project path and a
design name both nest, so two variable-length paths cannot both be route segments. That is the
same constraint that put `?design=` there at Phase 30. `/-/` is the convention this audience has
already read.

**`repositories/` went too, decided mid-build, and the property that decided it is worth naming:
every prefix of a design's URL is a page.** Drop the design and you have the repository, drop the
project path and you have the server, drop the server and you have what this browser holds. A
`repositories/` segment sat in the middle of that chain and broke it — `/designs/repositories/github.com`
was not a page and never could be. The cross-host repository browser went with it and is not
missed: it fanned out a provider call per connection before rendering, where `/designs` now names
the servers off the JWT and asks nobody anything.

**The provider comes off the host**, so the route is the repository's own URL minus the scheme —
which `repositoryUrl` already computes. The cost: a host with no connection 404s rather than
being parseable from the URL alone.

**Not a merge of the two lists.** `/designs` shows what this browser holds and, separately, which
servers you can reach; a server's repositories are one click away at `/designs/<host>`.
`docs/roadmaps/30-the-provider-port.md`'s reason for not merging the DESIGN lists — a merged one needs an index
cache and the webhooks to invalidate it — is untouched.

**Reopened 2026-08-27: the branch joins the address.** The milestone shipped an address that
named the repository and the file and not the VERSION — in a tool whose claim is that a design is
a file in a git repository, that is the third of its identity git exists to provide, and the
consequence was concrete: two people opening one link saw different designs, because the answer
came from whatever the working copy's HEAD happened to be.

`?branch=scale-up`, and **omitting it is `main`** — one view, one address, so `?branch=main` is
never written. The cost is that HEAD stops being the authority, and `ensureOnBranch` is what pays
it: it answers with WHY rather than a boolean, because a branch that is not there should fall
back to the default with a toast, while **uncommitted work should refuse the address outright** —
a checkout rewrites the files, and no query string is worth discarding work for. A bad branch
falls back rather than 404ing on both routes, because a link outliving the branch it named is
ordinary and "page could not be found" sends somebody looking for a page rather than for a
branch.

**The last branch is remembered, and it rides on the LINKS into a design** rather than on how a
bare address is read — consulting it at the destination would mean one URL opening different
designs for two people and telling both it was the default. A branch name is a pointer, not
Design data, so invariant 12 is untouched: it could not let anybody use the tool across a reload
with no account.
