# Phase 40 — propose from the canvas

A branch stops being somewhere work sits and becomes something you can ask for. And the gate
stops only saying what is wrong with a design, and starts saying what CHANGED about it — which
is the one thing on a pull request that needs a solver to produce.

## Status

**Scoped 2026-08-28, refreshed 2026-08-29, built and closed 2026-08-30.** The spine's next after
Phase 39.
Steps 1 and 2 are shipped; Step 3 was declined at scoping and stays declined. The concern below
cleared when Phase 44 closed all three of `docs/evidence/design-doc.md` §2's consequences; finding 4 is what
Phases 44 and 45 added to it, and it turned out to be the shape of the report.

**Two things the build settled that the scope left open.**

**`--against` is its own command, `kzkt diff <base> [paths…]`.** The scope left the choice to
"the flag list once it exists", and the argument that decided it is CI-shaped rather than
aesthetic: a pull request from a fork gets a read-only token, so the step that POSTS a comment
has to be skippable while the step that GATES must not be — and one command cannot be
half-skipped. `check`'s exit code is its interface and means "your design is wrong"; a
comparison has no verdict and returns OK unless it could not run.

**The base is a DIRECTORY, not a ref.** The scope's own wording wavered — "takes a ref and the
shell hands it the text" — and a directory is what makes that sentence true. `git worktree add`
is one line in a workflow and the same line under GitLab CI; teaching the CLI to resolve a ref
would put `child_process` into a package fenced against `node:*`, where `cli/` is exempt only
for reading files.

**And one thing the build found that had nothing to do with it.** The repository's own design
gate had NEVER passed — 27 failures in 30 runs, zero successes — and this was the first pull
request to look. `pnpm` writes its `> pkg@version` banner to stdout, so `> kzkt.sarif` captured
it and the file was never valid JSON. Two more layers sat behind that one: the SARIF upload sat
BETWEEN `kzkt check` and `kzkt fmt --check`, so its failure SKIPPED the gates below it — which
is why 30 red runs told nobody anything — and code scanning cannot be enabled on a private
personal repository at all, so the upload is `continue-on-error` until this repository goes
public. A gate that is always red is a gate nobody reads, which is the failure this repository
exists to demonstrate against.

## The number, because it collides

`docs/evidence/git-native.md`'s spine table calls this **38** — _"propose from the canvas, and the PR
answers back"_ — and 38 was spent on the address phase. The arc's numbers are described there as
"the order", and they stopped being the order at that point rather than here: 38.5, 39 and 39.5
all followed the built sequence, not the table. So this is 40 by the built sequence, and the
arc's own 40–43 are labels rather than positions now. Said once, here, instead of renumbering a
record.

## The concern, stated before the scope rather than after it

`docs/evidence/design-doc.md` §"The funnel is visual, and the gate is the moat" was decided five days ago and
its last clause is about exactly this choice:

> What changes is what gets built and said FIRST, and **where effort goes when the two compete.**

This is gate work — the **Defend** step. That entry names three consequences as _"none of them
captured yet"_, and all three are **Discover** work: the board draws how things are FARING rather
than what was designed (no fan-out, no retry, no timeout, no breaker); every starter scenario is
close to a chain, and _"a chain does not photograph as a system"_; and the README still opens in
the old order. By that document's own rule, those win a collision with this.

**Scoped anyway, and the reason is that the collision is smaller than it looks.** Step 1 below is
a URL builder, Step 2 is a flag on a command that already exists, and Step 3 is a decision rather
than code. The version of this phase that genuinely competes for effort — a GitHub App that
authors check runs and receives webhooks — is the version this scope declines, and it declines it
for reasons that have nothing to do with the funnel. What is left is small enough to sit beside
the wedge work rather than in front of it.

**The collision cleared the next day (2026-08-29), which is worth recording rather than quietly
dropping.** Phase 44 closed all three consequences: the starters gained real topological width,
detail arrives with distance so a board reads at every zoom, and the README opens on the canvas.
`docs/evidence/design-doc.md` §2's bullets are struck through. So this phase no longer runs against that
document's tie-breaker, and the caveat above is history rather than a live concern. **Nothing
about the scope changes** — it was small on its own merits, and the argument for keeping it small
was never the collision.

## What already exists

| Piece                                     | Where                                       | State                     |
| ----------------------------------------- | ------------------------------------------- | ------------------------- |
| a branch, pushed, that the remote has     | `refs.ts`, `remote.ts`, the git panel       | built                     |
| whether that branch is the default        | `LocalRepositorySnapshot.branch` + `remote` | built                     |
| whether everything on it has landed       | `unpushed`, `remoteBranches`                | built                     |
| findings as CI annotations                | `kzkt check --format github` / `sarif`      | built, and dogfooded here |
| what a change DOES to a design            | `compareSolves` (`simulation/solve-diff`)   | built, and in the package |
| a place to put an action in the git panel | `ActionRow` (`git-controls.tsx`)            | built                     |
| the sentence a PR opens with              | `draftCommitMessage`                        | built                     |
| **proposing**                             | —                                           | **to build**              |
| **the gate saying what changed**          | —                                           | **to build**              |

## Four findings that shape it

### 1. The port already drew the line, and it is not where the arc's title puts it

`src/git-provider/port.ts` names its own growth:

> - **`openPullRequest(...)`** — Phase 38.
> - **`createCheckRun(...)` / `verifyWebhook(...)` / `parseEvent(...)`** — the CI and webhook slices.

So authoring a check run and receiving a webhook are **a different phase**, written down as such
before this one was scoped. "The PR answers back" reads like one phase and is two, and the port
is the thing that noticed.

### 2. A webhook would put a backing service back

`docs/evidence/git-native.md` parks _"webhook dedupe"_ with "the PR slice" and points at Upstash. Phase 36
deleted the last backing service, and `CLAUDE.md`'s stack section now makes a claim of it:

> **There is no backing service.** `pnpm install && pnpm dev` is the whole of setup.

A webhook receiver needs somewhere to remember delivery ids, because providers retry and
at-least-once is the contract. So the cheapest honest version of "answers back" is one that is
**asked** rather than **received** — and the cheapest version of that is one that is not asked by
this app at all. See finding 3.

### 3. Proposing can cost no permission, and the precedent is this codebase's own

Creating a pull request through the REST API needs `pull_requests: write`. On a GitHub App that
permission is declared on the App and granted at installation, so adding it means **every
existing installation must approve it before it takes effect** — a re-consent for people who
installed this to store a file. GitLab is the same shape in different clothes: merge requests are
the `api` scope, and `CONNECT_SCOPES.gitlab` is `read_user write_repository`, so it is a new
consent there too.

The alternative is a link, and this project has already made this exact call once. `starter.ts`:

> A prefilled `github.com/new` costs no permission at all and gives MORE: the API creates an
> empty repository, and a template hands back one that already contains `.kzkt/` and a
> `kzkt check` workflow.

The same move exists for a pull request. `https://<host>/<owner>/<repo>/compare/<base>...<head>?expand=1&title=…&body=…`
opens the provider's own "Open a pull request" form, prefilled; GitLab's is
`/-/merge_requests/new?merge_request[source_branch]=…&merge_request[target_branch]=…`. Zero
permissions, works on a self-hosted Enterprise Server or GitLab instance because the host is
already a variable here, and it hands the person the provider's review UI — which is where they
were going anyway.

**What it costs is the PR's identity.** This app never learns the number, so nothing here can
key on it. That is the whole of the trade, and Step 3 is where it gets paid or declined.

### 4. A design diff and a solve diff are different questions, and the corpus now straddles the line

**Added 2026-08-29**, because two fields landed after this was scoped and both sit in the gap.

`compareSolves` reports what a change did to the NUMBERS — p99, error rate, availability, total
rps, nodes that appeared or vanished. `canonicalDesignForm` reports whether the DOCUMENT changed.
Those were nearly the same question when this was written. They are three now:

| Class                            | Fields                                                                      | `differs` | Metrics |
| -------------------------------- | --------------------------------------------------------------------------- | --------- | ------- |
| outside the canonical form       | `layout`, **`routes`**                                                      | no        | same    |
| in the form, never in the solver | **`Edge.label`**, **`NodeInstance.label`**, text params                     | yes       | same    |
| in both                          | `replicas`, `fanout`, `retry`, `timeoutMs`, params that `affects` something | yes       | changed |

The middle row is the new one. Invariant 10 already named it — _"text params never reach the
solver"_ — but it was obscure until Phase 44 gave a node a name and Phase 45 gave an edge one.
Renaming an edge to `fetch line items` is a real, reviewable, intentional change that moves no
number at all.

The top row is new too, and it is invariant 11 working exactly as designed: aiming an edge must
not change what a design compares as, so a pull request that only re-routes edges produces a file
diff a reviewer can see and a `differs` of `false`.

**What this costs Step 2 is one sentence and one guard.** The comment has to be able to say three
things rather than two, and the two failure modes are symmetric: reporting `p99 +0.00ms` on a
rename is noise dressed as a finding, and saying _"no change"_ about a pull request that visibly
edited a design file is a bot contradicting the diff above it. Neither is hard; both are only
avoidable if the command knows the difference, which means **`--against` reports the canonical
comparison alongside the solve comparison rather than deriving one from the other.**

## Two halves, and only one is about the App

**Two halves, and only one of them is about the App.**

1. **Propose** — from the branch you are on, to the branch it came from, through the provider's
   own form. A URL and a button.
2. **The gate says what changed** — `kzkt check` learns to compare against a base ref and emit a
   comment body, and the workflow posts it with the token CI already has.

Half 2 is the one worth building, and it is the half that has nothing to do with the provider
port. `compareSolves` is in the package; the base design is `git show <base>:<path>`, which is
plain git in a checkout every CI already does. **The claim the moat rests on — that no adjacent
tool can say what a change does without building a solver — is delivered by a flag on a CLI, not
by a GitHub App.** That is the same argument Phase 23 made and is the reason it was built first:

> **The CLI is useful with no App at all.** A team that exports one design file into their repo
> can gate their PRs on it the day this ships.

## Steps

### Step 1 — propose, on the provider's own form

An `ActionRow` beside "Create branch", offered when the branch is not the default, the remote has
it, and `unpushed === 0` — three facts already on `LocalRepositorySnapshot`. It opens
`compareUrl(remote, base, head, title, body)` in a new tab.

~~The title and body come from `draftCommitMessage`, which is what the commit form already shows —
so the sentence somebody wrote about their work travels with it rather than being asked for twice.~~
**Wrong, and the section below has why: no title and no body are passed at all.**

**Where it lives is `git-provider/`, and it is not the port.** A compare URL is a string built
from a host, a path and two branch names; it needs no credential and no network, so it belongs
beside `install.ts` and `starter.ts` — the two modules that already do exactly this — and not
behind an interface with an adapter per provider. The port's test is _"can git answer it?"_ and
this one fails a different test: **nothing is asked of anybody.**

**Acceptance.** From a branch pushed to a repository, one click lands on the provider's PR form
with the base, the head and the subject already filled in. Nothing new is requested at
installation, and a repository connected before this phase needs no re-consent.

### Step 2 — the gate says what changed

`kzkt check --against <ref>` reads each design as it stands at that ref, solves both, and reports
`compareSolves` beside the findings. `--format markdown` renders a comment body.

It reports **both** comparisons, per finding 4: whether the canonical form differs at all, and
what the solve did. Three outcomes, and the middle one is the one that did not exist when this
was first scoped:

| The document                       | The comment says                                    |
| ---------------------------------- | --------------------------------------------------- |
| identical (`layout`/`routes` only) | nothing changed about this design                   |
| differs, metrics identical         | this design changed; it does not move p99 or errors |
| differs, metrics moved             | the deltas                                          |

Four things this must not become:

- **Not a bot that contradicts the diff above it.** Saying "no change" on a pull request that
  visibly edited a design file is worse than saying nothing, and reporting `p99 +0.00ms` on a
  rename is noise dressed as a finding. Both are avoided by reporting the two comparisons rather
  than deriving one from the other.

- **Not a network client.** `cli/` is "the ONE place allowed to touch a disk"; adding an HTTP
  client to the Apache package to post a comment would put a provider dependency in the half of
  the tree that exists to have none. It emits the body; the workflow posts it. That is also what
  makes it identical under GitLab CI.
- **Not a second solver path.** `tests/cli/check.test.ts` asserts the CLI and the canvas agree on
  the golden corpus, and a comparison has to join that guarantee rather than sit outside it.
- **Not silent when there is no base.** A first commit, a new file, a shallow clone with no
  `origin/main`: each is "nothing to compare against", which is a sentence, not an empty report.

**Reading the base is the caller's job, not the command's** — `--against` takes a ref and the
shell hands it the text, the same way `check` already takes text rather than reading a repository
it does not know the shape of. `git show <ref>:<path>` in the workflow keeps `node:*` out of the
fenced side.

**Acceptance, and it is provable here before it ships anywhere.** `.github/workflows/design.yml`
already gates this repository on `kzkt/checkout.design.yaml`. A pull request against this repo
that changes that design carries a comment saying what it did to p99 and errors. The starter
template gets the same step afterwards — it is a product surface (`MILESTONE-23`), so it follows
the thing that has been run rather than leading it.

**The one limit to write down.** A pull request from a FORK gets a read-only `GITHUB_TOKEN` on
the `pull_request` event, so the comment step cannot post. The honest handling is that the
comment is a step that may be skipped, not a gate that fails — the check itself already runs and
already fails the build, which is the part that matters.

### Step 3 — whether the PR comes back into the canvas

**A decision, and it is the only expensive thing here.** Bringing a PR's state onto the board —
open, merged, checks passing — needs `pull_requests: read` and `checks: read`, which is the
re-consent finding 3 describes, plus a poll, plus a place to draw it.

It is scoped as a question rather than a step because the answer is not obvious and the phase is
useful without it:

- **For:** the address phase made a design a place you go, and a design whose proposal is open
  somewhere else is a fact the board is silent about.
- **Against:** the person is one click from GitHub's own PR page, which shows all of it, updates
  without a poll and needs no permission. Building a worse copy of it inside the canvas is the
  "third account of the same subject" that `docs/roadmaps/38.5-one-panel-for-git.md` spent a phase learning not
  to build.

**The scope's recommendation is to decline it for now** and revisit when something in the app
actually needs the number — Phase 42's "design and infra in one pull request" is the first thing
that plausibly does, because it has to put two changes in ONE PR and therefore has to know which.

### The prefill that had to come out, found by opening the form

Step 1 passed `draftCommitMessage`'s subject and body into the compare URL, on this document's
own reasoning: _"the sentence somebody wrote about their work travels with it rather than being
asked for twice."_ **It cannot, and the shape of the mistake is worth more than the fix.**

`draftCommitMessage(pendingEntries(store))` describes UNCOMMITTED work. `canPropose` requires
`unpushed === 0` — everything committed and pushed. Those are opposite ends of one cycle, so the
prefill had two shapes and both were wrong:

- **Clean tree**, which is the case the button is gated on: nothing pending, so the fallback
  `Update design` — structurally, every time.
- **Dirty tree**, after committing and starting again: a sentence about work that is NOT in the
  proposal, which is worse than a generic one.

`BranchActions` uses the same helper and is right to: naming a new branch happens WHILE work is
pending. Proposing happens after it is gone.

**The fix is a deletion, because the providers already do this and do it better.** Measured on a
real two-commit branch: with `title=Update design` GitHub's form said "Update design"; with the
parameter absent it said **"Sale prep 2026"** — the humanised branch name, its rule for several
commits, and the single commit's own subject when there is one. So the sentence does travel with
the work: it travels in the commit, and passing our own is what stopped it arriving.

It also kills the alternative fix before it starts. Reading commits between the branch and the
base to build a better title is real work through `workspace/storage/history.ts`, and it would
have reimplemented — worse — what the page we are already sending people to does for free.

**No test would have caught it**, and that is the part to keep. The unit tests passed a title
through faithfully and never asked whether the title is ever worth passing; every one of them
still passed with the wrong value in it. It took opening the form and looking. That is Phase 45's
rule in a different costume: a value nothing can contradict stays wrong, and here the only thing
that could contradict it was the provider's own default, which we had suppressed.

### Three more, all found the same way

The prefill was the first of four, and the other three came from the same place: opening the app
and using it. **None of them was a bug a test could hold.** All 1748 passed throughout — through
a generic title, through the wrong word for GitLab, through a euphemism on the button, and
through an offer bound to an event that never fires.

**A unit test checks that a value is passed through faithfully. It never asks whether the value
is worth passing.** That is Phase 45's rule in a third costume — a channel nothing can contradict
stays wrong indefinitely — and here the only thing that could contradict any of these was the
running app.

#### The control could not be found

The button shipped where this scope put it: _"an `ActionRow` beside Create branch"_. That is a
14px icon, in a popover, behind a status-bar chip, with no visible text — and the person it was
built for could not find it while actively looking, having just read what it does.

Following the instruction was the mistake. "Create branch" and "Download bundle" are things
somebody goes looking for when they already want them; **proposing is the thing the tool should
say is available at the moment it becomes available** — the branch just pushed, nothing is
outstanding, there is now something to ask for.

So the offer moved to where that happens, and the panel keeps its control for anyone who comes
back later. A push had been SILENT until then, which is what made it the right place: four facts
became true at once and nothing on screen said so.

#### The verb is ours, the noun is theirs

The button said "Propose" — neutral, a verb, and the word this arc's spine table uses. That was
defensible only while nothing else branched on the provider. The moment the toast needed a noun it
could not fake, the argument collapsed: **the map already existed, so using it in the label cost
nothing**, and a label is what somebody reads before clicking.

The noun cannot be neutral in the one place it matters. GitLab has merge requests, and the toast
said "pull request" to a GitLab user until this was caught — wrong exactly where somebody checks
our vocabulary against the page we just sent them to. `PROPOSAL_NOUN` is the shape
`GIT_PROVIDER_NAME` already set, and `ActionRow`'s own docstring had settled the label question
before any of this: _"The full phrase, because the icon is the only visible label."_

Each surface now says the whole thing exactly once — `Open a pull request` on a control that is
only an icon, `Open a pull request into main?` where there is room to name the target, and `Open`
on the button under that line.

#### Committing is what pushes, so the offer followed the wrong event

The offer was wired to the sync button. It never fired. `BoundRepository.commit` has always
pushed — `repository-binding.ts` runs `refresh()` then `sendUnpushed()` — so by the time anybody
presses sync there is nothing left to send and `onSync` takes its `unpushed === 0` early return.
Committing and pushing a real branch produced "Took the repository's newer version" and silence,
with the commit already on the remote.

**"You just pushed" is really "you just committed."** The offer follows the commit now; sync keeps
its call for the case that remains, which is retrying a push that failed.

That needed the binding to answer a question it was not answering. `commit()` and `push()` both
returned `void`, so a caller could not tell whether work reached the REMOTE — and offering to open
a pull request after a failed push is worse than not offering. Both return `boolean` now, which is
`sync()`'s own shape and its own argument: _"The answer says what a caller should tell somebody,
because 'nothing happened' has two meanings that must not look alike."_ The guard is that boolean
and never the snapshot, which in scope was captured before the push and still says work is
outstanding.

## What this is not

**Not check runs authored by KZKT.** `createCheckRun` is named on the port as a different slice
and stays there. The findings already reach the PR as annotations and the security tab, via the
user's own CI, with no App involved — and Step 2 adds the only thing that was missing.

**Not webhooks.** See finding 2. Nothing here is pushed to; everything is asked for or emitted.

**Not merging.** Proposing is the act; approving and merging belong to the people and the
provider, and a tool that merges its own proposals is a tool nobody will install on a repository
that matters.

**Not a second review surface.** The comment is markdown in the provider's thread. There is no
KZKT-hosted view of a pull request.

## Open, to answer at the gate

- **Whether the comment replaces itself.** A PR with nine pushes gets nine comments unless
  something updates one, and updating needs the comment's id, which needs a write token to have
  found it. `gh pr comment --edit-last` exists and is the cheapest answer; whether the starter
  workflow should depend on `gh` being present is the actual question.
- **What a comparison says when the workload changed too.** `compareSolves` pins the workload as
  an input (invariant 4), so a PR that edits the traffic model and the design together produces a
  difference that is honestly attributable to neither. The canvas has the same problem and
  answers it by pinning what is on the board; the CLI has no board.
- **Whether `--against` belongs on `check` or on its own command.** It changes what the command
  is FOR — gating versus reporting — and `--fail-on` already exists to separate those. Decided
  against the flag list once it exists rather than in a document.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 40 — propose from the canvas, and the gate says what changed

A branch stops being somewhere work sits and becomes something you can ask for. And the gate
stops only saying what is wrong with a design, and starts saying what CHANGED about it — the
one thing on a pull request that needs a solver to produce.

#### `kzkt diff <base>` is its own command, and CI decided that

The scope left the choice to "the flag list once it exists". What settled it was not taste: a
pull request from a fork gets a read-only token, so the step that POSTS a comment has to be
skippable while the step that GATES must not be, and one command cannot be half-skipped.
`check`'s exit code is its interface and means "your design is wrong"; a comparison has no
verdict and returns OK unless it could not run.

The base arrives as a DIRECTORY rather than a ref, which is what makes the scope's own wavering
sentence true. `git worktree add` is one line in a workflow and the same line under GitLab CI;
teaching the CLI to resolve a ref would put `child_process` into a package fenced against
`node:*`, where `cli/` is exempt only for reading files. And `solveSource` is extracted from
`checkDesign` so both go through one parse-and-solve — a comparison with its own would sit
outside the guarantee that the CLI and the canvas agree on the golden corpus.

#### Three outcomes, because two had quietly become wrong

`canonicalDesignForm` says whether the document changed; `compareSolves` says whether the
numbers did. Those were nearly one question until Phase 44 named a node, Phase 45 named an edge,
and `routes` arrived outside the canonical form. Measured against a worktree at `HEAD~1`:

```
replicas: 4 → 2      p99 +6.3ms
label added          changed, and it moves nothing a solver can see
routes added         unchanged
```

The middle one is why the command carries both comparisons rather than deriving one from the
other. `p99 +0.00ms` on a rename is noise dressed as a finding; "nothing changed" on a visibly
edited file is a bot contradicting the diff above it.

#### Proposing costs no permission, which is the same call `starter.ts` already made

`POST /repos/{o}/{r}/pulls` needs `pull_requests: write`, declared on the App and granted at
INSTALLATION — so adding it makes every existing installation re-consent before anything works,
including everyone who installed this to store a file. A prefilled compare URL costs nothing,
works on a self-hosted instance because the host is already a variable, and hands the person the
provider's own review UI. What it costs is the pull request's identity, which Step 3 declines to
pay for: they are one click from a page that shows all of it, updates without a poll and needs
no permission.

#### The repository's own gate had never passed

27 failures in 30 runs, zero successes, and this was the first pull request to look. `pnpm`
writes its `> pkg@version` banner to STDOUT, so `> kzkt.sarif` captured it and the file was
never valid JSON. I had introduced the identical bug — `| tee diff.md` would have opened every
comment with two lines of it.

Two layers sat behind that one. The SARIF upload sat BETWEEN `kzkt check` and `kzkt fmt --check`,
so when it failed both the fmt gate and the new steps were **skipped**: the workflow reported a
failure that said nothing about any design while the steps that would have said something never
ran. That is why 30 red runs told nobody anything. And code scanning cannot be enabled on a
private personal repository at all, so the upload is `continue-on-error` until this repository
goes public — reporting must not turn a gate red, which is the same rule the reordering encodes.

#### Four fixes to Step 1, and not one of them was a test failure

The button shipped, and then four things came out of using it. All 1748 tests passed throughout.

**The prefill was always generic, and structurally so.** The scope's own promise — _"the sentence
somebody wrote about their work travels with it"_ — cannot hold: `draftCommitMessage` describes
UNCOMMITTED work and the button requires everything pushed, so the two are opposite ends of one
cycle. A clean tree gave `Update design` every time; a dirty one gave a sentence about work that
is not in the proposal, which is worse. The fix was a deletion: measured on a two-commit branch,
GitHub's form says "Sale prep 2026" when no title is passed and "Update design" when ours is. We
were not adding a prefill, we were overriding a correct one. That also killed the fix I was about
to build — reading commits between the branch and the base would have reimplemented, worse, what
the page we already send people to does for free.

**The control could not be found.** A 14px icon, in a popover, behind a status-bar chip, no
visible text — in the phase called "propose from the canvas", and the person it was built for
could not find it while looking for it. Following the scope's "an `ActionRow` beside Create
branch" past the point where it made sense: those neighbours are things you go looking for, and
proposing is the thing the tool should announce at the moment it becomes possible. A push had been
silent until then, so there was an empty moment exactly where it belonged.

**The verb is ours, the noun is theirs.** "Propose" was neutral and defensible only while nothing
branched on the provider. The moment the toast needed a noun it could not fake, the label had no
excuse — the map already existed, and a label is what somebody reads before clicking. The noun
cannot be neutral where it counts: the toast said "pull request" to GitLab users, wrong exactly
where somebody checks our vocabulary against the page we just sent them to.

**Committing is what pushes.** The offer was wired to sync and never fired: `commit()` has always
run `refresh()` then `sendUnpushed()`, so sync finds nothing to send and returns early. Found by
committing a real branch and watching nothing happen while the commit sat on the remote. The offer
follows the commit now, and `commit()`/`push()` return whether the work reached the REMOTE —
`sync()`'s own shape, for `sync()`'s own reason, since offering to propose after a failed push is
worse than not offering.

**The rule the four share.** A unit test checks that a value is passed through faithfully; it never
asks whether the value is worth passing. Phase 45's finding in a third costume — a channel nothing
can contradict stays wrong — and here the only witness was the running app.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 40 — propose from the canvas, and the gate says what changed

**Scoped 2026-08-28. Not built.** Full breakdown in `docs/roadmaps/40-propose-from-the-canvas.md`. The spine's next
after 39 — `docs/evidence/git-native.md` calls it 38, and that number was spent on the address phase, so
the arc's 40–43 are labels rather than positions now.

**Scoped with a concern on the record.** `docs/evidence/design-doc.md` §"The funnel is visual, and the gate is
the moat" decided five days ago where effort goes when the two compete, and this is gate work
while all three of the consequences that entry calls "none of them captured yet" are wedge work.
It is scoped anyway because the version that genuinely competes — an App authoring check runs and
receiving webhooks — is the version this declines.

**Three findings shaped it, and two of them shrink it.** `port.ts` already names
`openPullRequest` as this phase and `createCheckRun`/`verifyWebhook`/`parseEvent` as a different
one, so "the PR answers back" is two phases wearing one title. A webhook receiver needs somewhere
to remember delivery ids, which puts back the backing service Phase 36 removed and `CLAUDE.md`
now makes a claim of. And **proposing can cost no permission at all**: a prefilled
`compare/base...head?expand=1` opens the provider's own PR form, which is the move `starter.ts`
already made for repository creation, against an API route that would need `pull_requests: write`
declared on the App and re-approved by every existing installation.

**The half worth building is not about the provider.** `kzkt check --against <ref>` solves both
sides and reports `compareSolves` — the one thing on a pull request that needs a solver to
produce, delivered by a flag on a CLI rather than by a GitHub App, which is Phase 23's argument
applied again. It emits a comment body and the workflow posts it with the token CI already has,
so it stays out of the network and works identically under GitLab CI. Provable on this repository
first: `design.yml` already gates `kzkt/checkout.design.yaml`.

**Whether a PR's state comes back onto the board is left open and recommended against**, because
it is the permission, and the person is one click from the provider's own page — which updates
without a poll and is not a third account of the same subject.

#### Phase 40 — propose from the canvas, and the gate says what changed

**Built and closed 2026-08-30.** Full breakdown in `docs/roadmaps/40-propose-from-the-canvas.md`. Steps 1 and 2 shipped;
Step 3 declined at scoping and still declined. The Defend-versus-Discover concern it was scoped
under cleared when Phase 44 closed all three of `docs/evidence/design-doc.md` §2's consequences.

**`kzkt diff <base> [paths…]` is its own command**, and CI decided that rather than taste: a fork
PR gets a read-only token, so the step that POSTS a comment must be skippable while the step that
GATES must not be — and one command cannot be half-skipped. The base is a DIRECTORY, so
`git worktree add` is the caller's one line and `child_process` stays out of a package fenced
against `node:*`. `solveSource` is extracted from `checkDesign` so there is one parse-and-solve.

**Three outcomes, because two had become wrong.** `layout`/`routes` sit outside the canonical
form, `label` sits inside it and outside the solver, and everything else moves both — so the
command carries the design comparison and the solve comparison rather than deriving one from the
other. `p99 +0.00ms` on a rename is noise; "nothing changed" on an edited file contradicts the
diff above it.

**Proposing costs no permission**, the call `starter.ts` already made: `pull_requests: write` is
granted at INSTALLATION, so adding it re-consents every existing install. A prefilled compare URL
works on self-hosted and hands over the provider's own review UI; what it costs is the PR's
identity, which Step 3 declines to pay for.

**Step 1's four fixes came from using it, not from testing it**, and all 1748 tests passed through
every one. The prefilled title was generic by construction — `draftCommitMessage` describes
uncommitted work and the button requires everything pushed — and passing it OVERRODE a correct
prefill the providers already build from the commits. The control could not be found by the person
it was built for, so the offer moved to the moment a push makes it true. "Propose" lost to the
provider's own noun, because a GitLab user was being offered a pull request. And the offer was
bound to sync when `commit()` is what pushes, which is why `commit`/`push` now return whether the
work reached the remote — `sync()`'s shape, for `sync()`'s reason. **A unit test checks that a
value is passed through faithfully; it never asks whether the value is worth passing.**

**And it found that this repository's own gate had never passed** — 27 failures in 30 runs.
`pnpm` writes its banner to stdout, so the SARIF redirect captured it; the upload then sat
BETWEEN two gates and skipped them when it failed, which is why 30 red runs said nothing; and
code scanning cannot be enabled on a private personal repo, so it is `continue-on-error` until
this goes public.
