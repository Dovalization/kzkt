# Phase 43 — the provider port grows its second adapter

**Built 2026-08-31.** GitLab repositories list. The phase the arc sized `L` and that turned out
to be `S`, because the thing it was large for stopped existing two phases earlier.

## 1. Why it was small

`docs/evidence/git-native.md`'s spine table sized this `L` in 2026-08-19, and it was right then:
`GitProviderPort` had eight methods, so a second provider meant a second implementation of
`readFile`, `readHead`, `listTree`, `listBranches`, `createBranch`, `deleteBranch` and
`writeCommit`, each against a different API with different error bodies.

**Phase 39.5 deleted seven of them.** Once the working copy became a real clone, every one became
something git already does over a protocol identical on GitHub and GitLab.
`docs/roadmaps/29.5-a-second-git-provider.md` recorded the consequence the day it landed:

> The Phase 43 question this note reserved — whether the two adapters need different answers —
> does not arise, because there is one method and git answers the rest.

So this phase is `listRepositories`, once. **Nobody re-sized the table**, which is the same shape
as the stale statuses swept on 2026-08-30: an estimate describing a codebase that no longer
exists, sitting where somebody would plan from it.

## 2. What shipped

`src/git-provider/storage/gitlab/` — a client and an adapter, and `provider-port.ts` selecting
between the two by a `Record` rather than a chain of `if`s, so a third provider is a key that
fails to compile until it has one.

**Three decisions worth naming.**

**`min_access_level=30`, not `membership=true` alone.** GitHub lists what the INSTALLATION grants,
because an App may only touch where it was installed. GitLab has no such object — the OAuth token
carries `write_repository` and reach is decided by the user's own role — so the equivalent
question is "which projects does this person hold at least Developer on". Membership alone
includes Reporter and Guest projects: rows that list, and then fail on the first push. That is
the defect the GitHub adapter avoids by not calling `GET /user/repos`, arrived at from the other
side.

**A nullable `default_branch`.** A GitLab project with no commits reports `null`; GitHub reports
the name a first push would create. The port defines the field as "where a clone lands, and what
a proposal targets", so the two adapters have to agree, and the honest substitute is the name
GitLab itself would use — `main`. Wrong only on a self-hosted instance that changed its default
AND an empty project, where the cost is a clone landing on a branch that does not exist yet,
which is what cloning any empty repository does.

**A second client file rather than a shared one.** It is nearly its GitHub twin and the
difference is two request headers. `CLAUDE.md`'s rule of three says duplicate at two and extract
at three, and the reason applies rather than being ceremony: what looks like configuration today
is a guess about which parts are genuinely shared, and one provider's quirk landing in a common
module is how that module grows a `if (provider === …)`. **A third provider is when they merge.**

## 3. Two things found on the way, and one of them was live

### The GitHub client kept three methods for a port with one

`GitHubClient` carried `get`, `send` and `getAll`, plus conditional requests, a `RateBudget` on
every result and four outcomes — all of it serving the seven methods 39.5 deleted. Measured:
outside that file, nothing had read an `etag`, a `not-modified`, a `not-found`, a `RateBudget`,
`client.get` or `client.send` since. 244 lines to 132.

Cleaned **before** writing the second one, deliberately. Writing a second client means deciding
what a client is, and the answer on hand described a port that was gone.

### `isReadable` meant two things, and one of them told a user the wrong story

`readConnectionRepositories` built a port and set `isReadable: port !== undefined`. That was false
for GitLab, which had no adapter — and **also** false for any connection whose credential had
expired, because both arrive as an absent port. `RepositoryList` checked it first.

So a GitHub user whose token had died was told:

> Reading GitHub repositories is not built yet. The connection is fine — nothing here can use it.

Both halves wrong, and the remedy on offer was nothing. Nothing filters expired credentials
upstream — `/designs` maps every connection straight into `HostRepositories` — so the path was
live rather than theoretical.

It is the same failure the `listing: "unauthorized"` work of 2026-08-25 fixed one layer down,
which its own comment describes: _"until 2026-08-25 both arrived as an empty list, so a dead token
was reported as an ungranted installation and the remedy on offer could not work."_ That fix
added the right sentence and left a flag that short-circuits past it.

Giving GitLab an adapter is what made it visible: the flag now has one meaning, and that meaning
already had a better sentence below it. So the flag is gone, its story is gone, and a rejected
credential falls through to `CredentialRejected` — which existed and was unreachable for anyone
whose port could not be built.

## 4. And the checker had lost half its coverage

`SERVER_ONLY_MODULES` in `scripts/check-code-style.ts` names the modules BD002 requires an
`import "server-only"` on. **Four of its eight entries named files that do not exist**:
`shared/infra/prisma.ts` went with the database at Phase 36, `port-for.ts` was renamed
`provider-port.ts`, and `read-design.ts`/`write-design.ts` went at 39.5. Meanwhile
`provider-port.ts` and `connection-repositories.ts` carry the marker and were not listed, so
dropping one would not have been noticed.

That is precisely the failure `CLAUDE.md` records — _"a glob that matches nothing enforces
nothing, silently"_ — inside the checker that exists to catch it.

Both lists are corrected, and **`BD003` is the guard against a repeat**: an allow-listed path that
does not exist is an error naming itself. Verified by mutation rather than assumed — adding a
fictional entry makes it fire, removing it makes it quiet — and it carries two false-positive
cases, because it reads a hardcoded list of this repo's paths and every fixture in
`check-code-style.false-positives.test.ts` is a temp directory with none of them. An absent TREE
means "not this repository" rather than "these files were deleted".

## 5. What is not here

**No adapter test against a mocked `fetch`.** `tests/git-provider-port.test.ts` states the rule
and it holds for the second adapter as much as the first: such a test proves that our mock matches
our code, rather than that our code matches GitLab. The pure parts above it — `toCapability`,
`installUrl`, the rate-limit readings — are tested there and unchanged.

**No verification against a live GitLab account.** The shapes are read from GitLab's documented
v4 API and parsed narrowly, so a changed field fails naming itself rather than silently. The first
real connection is what confirms it, and `docs/roadmaps/40-propose-from-the-canvas.md`'s rule applies: where the only
witness to a value is the running product, budget for looking at it.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 43 — the provider port grows its second adapter

Built and closed 2026-08-31. GitLab repositories list, and the phase the arc sized `L` that came
in `S`.

#### It was small because Phase 39.5 made it small

`docs/evidence/git-native.md`'s spine table sized this in 2026-08-19 and was right then: `GitProviderPort`
had eight methods, so a second provider meant a second implementation of `readFile`, `readHead`,
`listTree`, `listBranches`, `createBranch`, `deleteBranch` and `writeCommit`, each against a
different API with different error bodies. Phase 39.5 deleted seven of them — once the working
copy became a real clone, every one became something git already does over a protocol identical
on both providers.

`docs/roadmaps/29.5-a-second-git-provider.md` recorded the consequence the day it landed: _"there is one method and
git answers the rest."_ Nobody re-sized the table. That is the same shape as the stale statuses
swept the day before — an estimate describing a codebase that no longer exists, sitting where
somebody would plan from it.

#### `isReadable` meant two things, and one of them told a user the wrong story

`readConnectionRepositories` set `isReadable: port !== undefined`. That was false for GitLab,
which had no adapter — and **also** false for any connection whose credential had expired,
because both arrive as an absent port. So a GitHub user whose token had died was told:

> Reading GitHub repositories is not built yet. The connection is fine — nothing here can use it.

Both halves wrong, and the remedy on offer was nothing. Nothing filters expired credentials
upstream, so the path was live rather than theoretical. It is the same failure the
`listing: "unauthorized"` work of 2026-08-25 fixed one layer down — that fix added the right
sentence and left a flag that short-circuits past it. Giving GitLab an adapter is what made the
flag's two meanings collapse into one, and the one it kept already had a better sentence below it.

#### And the checker had lost half its coverage

`SERVER_ONLY_MODULES` names the modules `BD002` requires an `import "server-only"` on. Four of
its eight entries named files that do not exist — `shared/infra/prisma.ts` went with the database
at Phase 36, `port-for.ts` was renamed, `read-design.ts`/`write-design.ts` went at 39.5 — while
`provider-port.ts` and `connection-repositories.ts` carry the marker and were not listed.

That is precisely `CLAUDE.md`'s "a glob that matches nothing enforces nothing, silently", inside
the checker that exists to catch it. `BD003` is the guard against a repeat: an allow-listed path
that does not exist is now an error naming itself, verified by mutation rather than assumed.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 43 — the provider port grows its second adapter

**Built and closed 2026-08-31.** Full breakdown in `docs/roadmaps/43-the-provider-port-grows-a-second-adapter.md`. GitLab repositories
list. **The arc sized this `L` and it came in `S`**, because the thing it was large for stopped
existing two phases earlier: `docs/evidence/git-native.md`'s spine table was written when
`GitProviderPort` had eight methods, and Phase 39.5 deleted seven of them. Nobody re-sized the
table — the same shape as the stale statuses swept a day before it, an estimate describing a
codebase that no longer exists, sitting where somebody would plan from it.

**Three decisions, and the first is where GitLab and GitHub genuinely differ.**
`min_access_level=30` rather than `membership=true` alone: GitHub lists what the INSTALLATION
grants, and GitLab has no such object, so the equivalent question is "which projects does this
person hold at least Developer on". Membership alone lists Reporter and Guest projects — rows
that appear and then fail on the first push. A nullable `default_branch`, where GitHub's never
is, resolved to `main`. And a second client file rather than a shared one, at the rule of three.

**It found a live defect one layer up.** `isReadable` meant two things — "no adapter for this
provider" and "this credential expired" — because both arrive as an absent port. So a GitHub
user whose token had died was told _"Reading GitHub repositories is not built yet. The
connection is fine — nothing here can use it."_ Both halves wrong, remedy nothing. Giving GitLab
an adapter is what made it visible, and the flag is gone.

**And `SERVER_ONLY_MODULES` had lost half its coverage** — four of its eight entries named files
that do not exist, while two files carrying the marker were unlisted. That is `CLAUDE.md`'s own
"a glob that matches nothing enforces nothing, silently", inside the checker that exists to catch
it. `BD003` is the guard against a repeat.

**Not verified against a live GitLab account.** The shapes are read from the documented v4 API
and parsed narrowly, so a changed field fails naming itself. `docs/roadmaps/40-propose-from-the-canvas.md`'s rule
applies: where the only witness to a value is the running product, budget for looking at it.
