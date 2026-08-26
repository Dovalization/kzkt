# Milestone 38 — one address for a design

Every design moves under `/designs`, the word "workspace" leaves the URLs, and a design's
address stops being a query string.

## Status

**Scoped 2026-08-26.**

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

## The shape, decided 2026-08-26

| What                    | Address                                                             |
| ----------------------- | ------------------------------------------------------------------- |
| What this browser holds | `/designs`                                                          |
| A local repository      | `/designs/local/<repositoryId>`                                     |
| A local design          | `/designs/local/<repositoryId>/<design>`                            |
| What the providers have | `/designs/repositories`                                             |
| A repository            | `/designs/repositories/<host>/<projectPath>`                        |
| A design in one         | `/designs/repositories/<host>/<projectPath>/-/<design>`             |
| Import                  | `/designs/import`                                                   |
| Scenarios               | `/scenarios`, `/scenarios/<id>` — **outside `/designs`, unchanged** |

### `/-/`, and why a separator is needed at all

**Next requires a catch-all to be the last segment of a route.** A project path is two or more
segments and nests arbitrarily on GitLab; a design name nests at any depth. Two variable-length
paths cannot both be route segments, which is the constraint that put `?design=` there in the
first place — `docs/MILESTONE-30.md` records it as the one place "a design is a resource, not a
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

This makes the route the repository's own URL minus the scheme, which
`repositoryUrl` already computes as `https://${host}/${projectPath}`. The address a user sees in
KZKT is the address they see on GitHub.

**The cost is stated rather than hidden:** a host with no connection 404s instead of being
parseable from the URL alone. That is the same answer the app already gives for a repository the
installation cannot reach.

## Steps

### Step 0 — the address, as a pure pair

`repositoryAddress` and `parseRepositoryAddress`, formatter and parser, tested as exact inverses
over the corpus of shapes: `github.com/owner/repo`, a GitLab nested group, a nested design name,
and every malformed case that must be rejected rather than guessed at.

Pure and dependency-free, because it is the one piece where being wrong is silent — a parser that
mis-splits produces a plausible repository that is not the one asked for.

**Acceptance.** Round-trip property holds for every valid shape. `owner` alone, a bare `-`, an
empty design and a path with one segment all reject.

### Step 1 — `sceneHref` says the new addresses

Every helper rewritten, `workspace` renamed to `designs`, `localDesign` and `repositoryDesign`
taking the new shape. Nothing else moves yet: the old routes stay and the new hrefs 404, which is
a broken app for one commit and a green gate.

**Not shipped alone.** Steps 1 and 2 land together.

### Step 2 — the routes move

Seven route folders, and `connectionByHost` beside them. `/workspace` → `/designs`,
`/repositories` → `/designs/repositories`, `/import` → `/designs/import`, and the two
provider/host route trees collapse into one catch-all.

**Acceptance.** Every address in the table above resolves. Opening a design, committing and
pushing all still work, verified in a browser rather than inferred.

### Step 3 — the local repository page

`/designs/local/<repositoryId>` has no equivalent today; a local design is reachable only at its
full address. It becomes the local mirror of a repository's design list, so both halves of the
table have the same page at the same depth.

### Step 4 — the word leaves the copy

"Workspace" as a heading, a title and a sentence. `src/workspace/**` keeps its name and so does
`kzkt-workspace-<accountId>`: the context is the git-in-the-browser mechanism, which is what the
word is accurate for, and renaming the IndexedDB prefix orphans every local design — the hazard
Phase 36 spent a step avoiding.

## What this is not

**Not a merge of the two lists.** `/designs` and `/designs/repositories` answer different
questions — what this browser holds, and what a provider has. `docs/MILESTONE-30.md` declined
merging them because a merged list needs an index cache and the webhooks to invalidate it, and
that reason is untouched. They sit under one prefix; they are still two pages.

**Not a redirect layer.** The old addresses stop working. Nothing has been shared, no design has
a stable public URL yet, and a redirect table is a thing to maintain for a reader who does not
exist.

## Open, to answer at the gate

- **Whether `/designs` should be the menu's design entry point or stay a second click.** `/` lists
  ways in; with one prefix, the menu could point at `/designs` alone.
- **Whether `parseRepositoryAddress` belongs in `git-provider/`** rather than beside `sceneHref`.
  It is repository identity, which that context owns; it is also route vocabulary, which the pair
  argues should sit with the formatter.
