# Interludes — work between the phases

Twelve units of work that never got a phase number: three interludes, two audits, a
substrate re-ask, a quality pass, a coherence pass, and the four number moves that made
Phase 46's claim possible.

They are here because they are the same shape as a phase record — something was
investigated or built, and findings came out of it — and because inventing numbers for them
after the fact would make the sequence say something it did not.

**Absorbed from the devlog, whole.** Their decisions are ADRs and their measurements are in
`docs/evidence/`. What is kept here is the narrative: what was tried, what broke, and what
was found on the way.

## Interlude — the second math audit, where the model catches up with its own documentation

Two sessions of solver work between phases, both shaped by the same test: does the number the
board shows mean what the words beside it say. The first pass (recorded in
`tests/solver-parity.test.ts`'s header) fixed what the model said about retries, shedding and
occupancy. This one went after the places where the model contradicted **itself** — its own
comments, its own registry copy, its own sibling fields.

#### One distribution instead of a different assumption per call site

The registry states a p50 and a p99 per component, and the walk carries both — so every
question about the shape between and beyond them now goes through one log-normal fitted to
that pair, in `solver/quantiles.ts`: the p95, the mean, the chance of exceeding a timeout, and
the cost of waiting for the slowest of N parallel calls. Before, each of those had its own
assumption (a bare constant, an exponential, nothing at all), and the registry's own pairs —
45/12, 18/3, 4/1 — are three different tail shapes that a single constant flattens. Degenerate
pairs keep the old exponential, and both models agree at the one point the registry actually
states: a timeout at the p99 fires one percent of the time.

#### The contradictions, each now resolved in favour of the words

- **Shedding claimed to bound latency and didn't.** `servedFraction`'s comment says a shedder
  refuses work "to keep latency bounded", and the congestion factor divided OFFERED by
  capacity, charging the survivors the full clamp anyway. Congestion runs on the served rate
  now, so a shedder plateaus at its own declared threshold.
- **`queueDepth` claimed a bound the latency ignored.** A bounded queue cannot hold more wait
  than its own drain time, so the saturation plateau is now `serviceTime + queueDepth ÷
serviceRate` — a number the contributor stated — rather than the end of the display clamp.
  Identical latency at 2× and 4× is what a full bounded queue does; what grows is loss.
- **The registry promised replicas don't cure a hot partition, and they did.** Phase 3's log
  recorded this as "the model is left alone" because moving numbers was forbidden then. Moved
  now, deliberately: a shard is a unit of serialisation, so an even key reaches at most
  `shardCount × rpsPerReplica` — replicas help until the hot leader has a machine to itself,
  then stop. Shards, which cancelled out of the formula at zero skew, become the lever that
  raises the ceiling.
- **A cache saved the database and appeared to buy no latency.** The walk charged every
  request the store's wait on both tracks. A child's wait now counts toward the q-quantile
  only when enough requests reach it (`forwardedFraction × share > 1 − q`), so the store stays
  in the p99 — 15% miss, far more than 1% — and leaves the p50, because the median request is
  a hit. Failure residuals weight by the same reach: a dead store fails the reads that touch
  it, not the ones its cache absorbed.
- **Fan-out multiplied load and failure but not the wait.** A caller needing N responses waits
  for the slowest; the wait is the target's pair requantiled at `q^(1/N)`. Zero widening for a
  zero-width pair, because N deterministic calls finish together.
- **Little's Law was fed a p99.** `L = λW` is a statement about the mean, and occupancy was
  overstated by the width of the tail — ~4.6× under the model's own fit. `queueing` now fires
  when workers are actually occupied, and the fixtures that relied on the inflation now pin
  concurrency down to where a blocked node is genuinely blocked.
- **The headline availability measured something else.** `(Σoffered − Σserved)/Σoffered` over
  every node is hop-weighted shedding: it counted a request once per hop and never saw
  `baseErrorRate` or timeouts, so a chain with visible entry failure headlined 100.0%. The
  headline is now the walked failure at the entry points — the same quantity the node panel
  shows, at the boundary "availability" means.

Plus three that cost nothing visible today: convergence tests the undamped residual, so ε
means the same thing when damping is engaged; oscillation detection is per (node, class),
because the model's one oscillation source can flip two classes in antiphase under a flat
total; and `NodeState.latencyMs` is the worst class's walk rather than the first-declared
one's, since `carries` and per-class timeouts make latency genuinely per-class.

#### The rule that could finally say what it meant

`datastore.hot-partition` matched "over its ceiling AND fine on an even key", which goes
quiet the moment the store would be over anyway — at exactly the loads where skew does the
most damage. The matcher deliberately has no arithmetic, so the ratio became a solved field:
`NodeState.skewPenalty`, how many times over an even key would out-serve this one. The rule
now says "over its ceiling and skew costs half again", which keeps firing when skew compounds
an overload, cannot fire on an even key, and cannot fire on a store that is merely
leader-bound.

Every deliberate number move is recorded with its reason in the parity header, as before.
Still open, and recorded rather than hidden: async latency semantics, queue overflow feeding
back into `served` (the drain-time plateau reports fullness but rejection is a fixed-point
change), and `mergeByClass` dropping a uniform scalar default — invisible until a second
traffic class exists.

---

## Interlude — the second traffic class, and the bugs that were waiting for it

Invariant 2 says load propagates as a per-class vector **from the very first commit**,
because scalar-to-vector is the one retrofit that touches every line of the solver. That
cost was paid in Phase 0. It then ran with N = 1 for three phases, because
`createDefaultWorkload` declared one class and nothing in the UI could add a second.

So this round was not really about building a class editor. The editor is a form. It was
about what a form makes reachable.

#### The decision that shaped the rest

The rule waiting since Phase 3 was `cache.on-write-path`, drafted as _an edge whose
`carries` names a write class_. That spelling cannot work: `TrafficClass.id` is an open
set a scenario invents, so a rule saying `carries: "write"` matches a workload that
happened to call it that and misses `writes`, `mutations` and `checkout`.

The same gap sat one layer down in the model. `forwardedFraction` returned `1 − hitRate`
for a cache regardless of class, and `hitRate` is a scalar the registry cannot make
per-class — a component definition is workload-agnostic and cannot name a class id some
scene invents. So the first write class would have been absorbed at the read hit rate,
and the rule quoting `cache.yaml`'s _"Does NOT help writes"_ would have fired on a board
whose numbers said the opposite.

`TrafficClass.kind`, a closed `read | write` pair, makes both well-founded at once. Not a
label — the one thing about a class that changes an archetype's behaviour. `"batch"` and
`"analytics"` are not missing values; they say where traffic comes from, which `source`
and `rate` already answer. Optional, and absent means read, so every workload in
existence keeps meaning exactly what it meant.

#### The persistence hole nobody had noticed

Three bugs, all invisible while the workload was always the default, all silent data loss
the moment a class became authorable. `startAutosave` wrote `state.scene` alone, so a
local draft had nowhere to put a workload. `SceneProvider` built a fresh default even when
opening a saved design, so the `workload` column was written and never read back. And
`saveScene` took `existing.workload` specifically so a scene save could not wipe one —
which meant no edited workload could ever reach the column at all.

Found by reading the save path before building on it, not by losing anything.

#### Three collapses that were only ever correct with one class

- **A cache absorbed writes.** Above.
- **`mergeByClass` dropped a uniform scalar.** An edge declaring `fanout: 3`, edited for
  reads, left writes falling back to 1. Reproduced in the browser within a minute of the
  editor existing. It moved out of the panel into `by-class.ts`, beside the `forClass`
  whose fallback semantics it has to respect — and the scalar is now materialised across
  the declared classes rather than kept as `default`, because `default` makes clearing
  one class impossible: `forClass` reads an absent key AS the default, so removing one
  would restore the value the removal meant to take away. The old comment called that
  "right for fan-out and wrong for timeout". It is one rule, not two, once the scalar is
  spread instead of hidden behind a fallback.
- **Little's Law used the totals.** Occupancy paired the TOTAL served rate with the WORST
  class's wait. `L = Σ λ_c W_c`; a one-term sum is exactly the old product, so nothing in
  the parity file moved, and with a slow minority class the two forms differ by 2×.

That last property is the one worth naming: **every number move this round is gated
behind a field that no existing document sets.** All 466 tests passed untouched at each
step, and the parity header records the moves anyway, because "nothing moved" and "the
change is inert" look identical from the outside and only one of them is true.

#### Left open, deliberately

`system.p99` is a maximum over entry points AND classes, so a nightly batch at half a
percent of the load owns the headline. The walk already knows the right shape of answer —
it gates a child out of a quantile when its reach falls under 1−q — and applying the same
gate here needs a rule for when no class clears the bar, and puts a second step-change
into a number people read at a glance. Overstating a tail is the safe direction for a tool
whose whole claim is that it does not overclaim, so it stays a maximum, with what that
means written where the number is computed.

#### A deferral that turned out to describe nothing

"Queue overflow feeding back into `served`" was carried as open by the second math audit
above, by `queueDepthOf`'s own comment, and by every handoff since. Read against the code
it is not a gap. `servedFraction` caps served at `effectiveRps × shedAbove`, and
`shedAbove` defaults to `1` — so every node with a ceiling already refuses what it cannot
serve, queue or no queue. The "second admission-control stage" the comment deferred to
would have been a no-op.

The division of labour was complete rather than half-built: `shedAbove` bounds the served
RATE, `queueDepth` bounds the WAIT through the drain-time plateau. What a bounded queue
would add beyond those is absorbing a BURST, and a closed-form steady-state model has no
bursts — against a persistent excess a finite buffer fills and the reject rate settles at
λ − μ, which is what the code computes.

Pinned rather than argued: a 100,000-deep queue in front of a 1,000-rps service, offered
8,000, serves exactly 1,000. The audit entry above is left as it was written, because it
recorded what was believed at the time and the log is written as it happens — but the
comment that misled three sessions of planning is gone.

Worth naming as its own lesson: this cost more than the correction did. A deferral is a
claim about the code, and this one was never checked against it — it was inherited,
restated, and used to scope work that would have been building against a gap that was not
there.

Also still open, carried forward: async latency semantics. 489 tests, up from 466.

---

## Interlude — bounded contexts, and the fences that had never been tested

The folder names stopped describing their contents and it took an inventory to see how far.
`engine/` was 23 top-level files of which **12 were board geometry** — camera, projection,
picking, the four `*-geometry` modules, the node figures. The folder named for the
simulation engine was mostly drawing maths. `lib/` was six unrelated things in twelve
files: registry loading, local persistence, cloud persistence, config, helpers, a cache.
"Where does this go" had no answer, so new code landed wherever.

Six bounded contexts now, named and mapped in `docs/reference/strategic-ddd.md`: Simulation, Design,
Board, Render, Scenario, Registry, over a `shared/` that is not a context. Each owns its
schema; the barrel is gone.

#### What the move found

Every step turned something up, which is the argument for doing it rather than the cost of
doing it.

**The renderer looked like it read a store.** `board-view.ts` imported
`@/store/interaction-store`, which is the one thing a conformist downstream context must
not do. It never did — it wanted `Hovered` and `hoveredNodeId`, a type and a pure predicate
that happened to be _written_ in the store's file. They live in `board/hovered.ts` now, and
"the renderer never reads a store" went from a comment to a rule.

**Nothing stopped a pure module importing React.** The old fences listed internal `@/`
layers only. `engine/` imported nothing but `zod`, so the guarantee held for three phases
without ever being tested — which is how a guarantee turns out to have been a habit.
Naming packages found two more of the same shape: `node:fs` under `src/` breaks the client
bundle rather than failing review, and `zustand` in `render/` would make the renderer read
the store it is defined as never reading.

**`palette.ts` was on the wrong side of a line nobody had drawn.** Five React components
imported it and no Pixi consumer outside `render/` did. It encodes `STATUS_COLOUR` and
`SEVERITY_COLOUR` — domain vocabulary rendered as colour, which both surfaces need and
neither owns. It is `shared/lib/palette.ts`.

**`DesignDiff` was declared among the solver's output types** and is a statement about two
documents. Moving it did not create a dependency; its `impact` field always carried
`SolveResult["system"]`. It made the existing one an import instead of a shared file.

**`attemptsSlot` and `autosaveSlot` looked alike and are not.** `autosaveSlot` switches on
`scene.name`, which is knowledge about screens, so it stays in `app/`. `attemptsSlot` takes
an id and answers a question about storage, so it went to the module that reads it.

#### What the move cost

Two bugs, both mine, both the same shape: extracting a block by matching the first `}`
rather than the balanced one. It cut `DesignDiff` short, and then truncated `attemptsSlot`
inside its own template literal, because `` `sdc:attempts:${scenarioId}` `` contains a
brace. `tsc` caught both immediately.

One silent failure worth remembering. `simulation/output.ts` kept a `./shared` relative
that no longer resolved after the move, and **an unresolved import is `any`, not an
error** — so `NodeStatus` quietly stopped being an enum and forty `Record<NodeStatus, …>`
lookups failed instead, none of them near the cause. Whole-directory moves are safe; a file
lifted out of a directory needs its relatives audited.

And two consumer counts taken from absolute imports missed relative ones — `node-figures`
looked render-only and is imported by `node-badges` next door, `build-registry.ts` reaches
for `../src/lib/...` and no `@/` substitution would ever have found it.

The fences were checked the way `eslint.config.ts` says its originals were: by adding a
forbidden import and watching lint reject it, once per context as each was created, on both
the fenced and the exempt side. `engine/**` and `store/**` were deleted the moment their
folders were, rather than left as reassurance.

#### React finally has an environment

The gap Phase 4 named and left. `@testing-library/react` over `jsdom`, as a **second Vitest
project** so the node suite keeps its two-second run and pays no jsdom startup. Mounting
`Board` stays out — Pixi touches `window` at import — but everything else is plain React.

Eleven tests, aimed at claims that already existed and could not be checked: the gate
through `FindingsProvider` rather than through its predicate, which is what MILESTONE-4.5
step 4 actually asked for; the quest log's three commented-but-untested decisions; and
`FindingsSummary` returning `null`, the single line that lets withholding be one change at
the provider instead of a mode four surfaces know about.

`CanvasProviders` came out of writing them. The four-deep provider nest was being written
by hand in `workspace.tsx` and in every test — and a test that arranges its own providers
proves its own arrangement works, so reordering them in the app would have left every test
green.

725 tests, up from 681. `src/` is `app board components design proxy.ts registry render
scenario shared simulation`.

---

## The substrate re-ask — asking whether git in the browser was ever the right thing

Not a phase. A question with a scheduled date, and the date arrived.

`docs/evidence/browser-git.md` was written a week earlier as a re-examination of a settled decision, and
it closed with an instruction to its future self: **"Re-ask before Phase 38/39, when pull requests
and merge either justify the object model or confirm it is never used."** Phase 38 shipped, Phase
36 had cleared the identity trap that blocked touching the working copy, and Phase 37 had built
the Commits tab the record named as its evidence. All three conditions, in one day.

#### The record's own cost figure was wrong

The case against the substrate rested on `src/workspace/` being 2,128 lines and `isomorphic-git`
being 4.8 MB. Both numbers were true and neither was the price.

**The two dependencies are separable**, and one already had a consumer that wanted no git at all:
`scenario/storage/attempt.ts`, added at Phase 35, uses LightningFS and says in its own comment
that it has "no commits, no branches, no remote". Nobody was arguing about substrates when that
was written, which is what makes it good evidence. So the filesystem (140 KB, two consumers)
stands on its own and survives any answer — the four-value model would need somewhere durable to
put `base`, `text` and `pending`, and that is exactly what LightningFS is.

What was actually under examination was 17 git operations across six files.

**And 4.8 MB is installed size.** Asked whether a lighter library existed, measuring gave:

|                      |                                                                         |
| -------------------- | ----------------------------------------------------------------------- |
| on disk              | 4.8 MB — source maps, three build formats, 188 KB of `.d.ts`            |
| the chunk that ships | 256 KB raw, **74 KB gzip**, loaded lazily and never on the board's path |

`sideEffects: false` is declared and tree-shaking is visibly working. So the replace case — delete
`git bundle`, rewrite a tested subsystem — was buying 74 KB of JavaScript that most sessions never
load. That is obviously a bad trade and was not obviously a bad trade at 4.8 MB. Corrected inside
the record rather than quietly above it, because a wrong cost figure in a decision record is what
gets cited later.

There is also no lighter git. LightningFS, ZenFS and Filer are filesystems; `simple-git` and
`nodegit` are Node-only; libgit2-via-WASM is heavier. The only lighter option is needing less git.

#### The Commits tab was better than the test it was set

Recommendation #1 had said: if the tab is mostly "here is what you did", the session command log
already showed that. It is not. It shows durable, cross-session, person-authored history with
messages somebody wrote, and selecting a commit diffs it and re-solves. The Timeline cannot — on a
fresh load it reads "Nothing yet."

But every column on it was already in the four-value model's `pending` list **except the oid**.
And the oid was the fiction: `fb8ed9a` is not the sha that lands.

#### The audience test, on screen instead of in an argument

The original predicted that being almost-git is worse with people who know git than being clearly
not-git. Phase 37 made that visible for the first time:

```
Snapshot of main    kzkt    1d ago    37…9
```

A bot commit at the root of somebody's branch, in a history presented as theirs, with the commit
body apologising for it in prose nobody reads.

#### Then a better question than the one being asked

The gate chose "keep it, retire the fiction" — drop the oid column, stop rendering the synthetic
root as a commit. Reasonable, and about to be built, when the question came back: **can't we just
make the sha work across local and remote?**

That is the better question, because retiring a fiction is worse than removing one. Four checks
settled it, in order:

1. **Git hashes the timezone offset.** The real object reads `… 1787767263 -0300`.
2. **GitHub's JSON APIs normalise it away.** Both `git/commits` and `repos/…/commits` answer
   `…18:01:03Z`. The instant survives; the offset does not — so a commit object cannot be
   reconstructed byte-exactly, confirmed by rebuilding one with `writeCommit` and comparing.
   (`.patch` preserves it, but that is a mailbox patch, not an object, and a series for a merge.)
   The documentation settles nothing: the field is specified as `YYYY-MM-DDTHH:MM:SSZ` while the
   request example shows `+12:00`.
3. **The wire protocol is unreachable.** `github.com/git/git.git/info/refs?service=git-upload-pack`
   answers 200 with no `access-control-allow-origin` — tested against a **public** repository, so
   it is not an authentication artefact. A browser needs a CORS proxy.
4. **A CORS proxy is a server**, in the path of every design read, and Phase 36 deleted every
   server this project had.

So the fiction is structural. Local history cannot be made real, its root stays synthetic, and no
descendant's sha can ever match. That does not reopen the decision — it turns it from a preference
into the only available answer.

#### What the failed experiment found on the way past

`repository-binding.ts` pushes and receives `result.landed`: **one `{ localOid, sha }` pair per
commit the remote accepted.** It kept `.at(-1)` as the branch's tracking pair and discarded the
rest.

The true sha of every pushed commit was being computed on every push and thrown away.

So the column was not deleted, it was corrected. Every pair now lands in
`refs/kzkt/pushed/<localOid>` — the same namespace and the same argument as
`refs/kzkt/remote/<branch>`, which has always held an oid the repository does not have. A pushed
commit names the sha GitHub actually has; an unpushed one names nothing, because it has not got
one. The column stopped being decoration and became the answer to "is this on the remote, and
under what name".

The root reads "Opened from the repository" now, muted and italic, with no author — identified by
author email rather than by position, because a repository with no remote has a real first commit
in the same slot and that one is somebody's work.

#### What it cost to find out

Four `curl`s, one `gh api`, one clone, and a twenty-line script. The ambitious version died in
about fifteen minutes, and the good version was sitting in a variable called `landed` that was
already being computed.

The lesson is the ordering. The instinct was to build the small cosmetic fix, and the question
"can't we just make it true?" was worth more than the fix would have been — first because the
answer is no and the reason is worth writing down, and second because looking for it went past the
thing that was actually wrong.

---

---

## The pages outside the canvas — a coherence pass

Not a phase, and it earned an entry anyway: it changed every route the board does not draw, and
three of its findings were defects rather than taste.

#### The substrate change had made a section redundant without anyone noticing

`/designs` listed "In this browser" beside a list of hosts. That was two different sets until
Phase 39.5, when browsing started cloning — after which every repository on a host was also in
this browser, and one repository filled three sections of one page.

The fix is a join rather than a deletion: the host list is the single list of remote repositories,
and a row this browser holds carries its own facts. It is literally the same `RepositoryRow`, so
the two read identically because they ARE identical. What is left of the local list is what
nothing else covers — a repository that exists here and on no server — and it stopped being called
"In this browser", which had stopped being true of it. **A section named for the absence of a
property is a filter; the sections are locations now.**

No cache and nothing to invalidate, which is what keeps this clear of the merged listing
`docs/roadmaps/30-the-provider-port.md` rejected: that needed an index of every host's repositories and webhooks to
keep it true, and this is a join on an id between a list the server just fetched and a directory
listing from the disk under this tab.

#### Three lists showed the same idea three ways

A design in a repository was an icon over a title over a mono path. A repository on a host was one
baseline-aligned line with no icon. A repository in the workspace had no dividers at all and its
designs wrapped underneath as bare links.

`list-row.tsx` is **slots rather than a template**, and that is the part that decided it. A
repository on a host has nothing true to put on a second line, and every shape that mandates one
has to invent filler — the full path repeated under a name that already contains it. Five
positions, and a row that skips one still lines up with a row that fills it.

Two constraints the shape had to earn rather than choose. The icon aligns to the first line's
optical centre, so a row growing a second line does not slide its icon down the side. And a row
whose second line is a set of links cannot also BE a link — the outer anchor swallows them — so a
held row links its title and an unheld one links the whole row.

#### Layout shift, measured rather than eyeballed

The skeletons looked right and were 13px short per row, on every list, every time. The cause is
that a bar sized to LOOK like text is sized like a glyph: `h-4` is 16px where the text it replaces
occupies its line box, 24px for `text-base`. Measured 60px against a real 73.

`TextSkeleton` puts the line height on the container and keeps the bar light inside it, so the two
numbers per type size live in one place. 72px now.

The board skeleton was worse in a way arithmetic could not find: its bars were guessed, and it
omitted the bottom panel entirely — 111px — so the status bar stood where nothing would land.
Measuring the real board fixed all four to zero.

#### Two things only a screenshot found

A divider below Recent that was two rules 24px apart: a `List` is bounded top and bottom and a
`PageSection` carried its own `border-t`, so a list ending a section sat just above the next
section's rule. Only a list draws one now.

And a row's trailing control was centred while its meta sat on the first line — invisible until
rows grew a second line, then plainly a pair that did not line up.

#### The suite that never ran

`test:stories` is allow-listed out of `pnpm test` because it needs a browser on disk, so a session
running `pnpm test` between every change hears nothing from it. Twenty failures had accumulated by
the time it was run.

**Thirteen were a stale Vite dep cache** — `Failed to fetch dynamically imported module` on
`axe-core` and the React shim — and clearing it left seven that were real. That is the second time
this suite has pointed at a phantom in one session, and the tell is the same both times: an error
about module loading rather than about the thing under test.

The seven were each a story asserting behaviour that had deliberately changed. The one worth
keeping is `StatusBar`, which waited for a dirty tree that could never arrive: mounting the board
opens a working copy, opening one CLONES since Phase 39.5, and Storybook serves no proxy. Every
canvas story with a remote-backed scene needs seeding now, which is why the loader lives beside
the fixture rather than in the file that first needed it.

---

---

## The solver audit — five built, one closed, and three that were not what they looked like

Not a phase. An audit of `packages/kzkt/src/simulation` — 17 modules, 4,971 lines — that left ten
ranked opportunities, and then the work of finding out which of them were real. Three were not,
and the pattern in how they failed is worth more than the code.

#### The two defects were found by reading, not by running

`RetryPolicy.budget` was declared at Phase 0 with the comment "Retry budget as a fraction of base
load — the actual fix for storms". The format serialiser round-tripped it to disk. Nothing else
read it. And `solve.retry-storm`'s own `explain` — the paragraph a user is shown when the tool
finds a storm — ends "the thing that actually bounds it is a retry budget."

So the tool named the repair, the schema carried the field, the file format preserved it, and
setting it moved no number. 1,759 tests passed over that.

The second was mine, and it got as far as a pinned parity assertion. Putting latency into the
fixed point made a divergent cycle report 26,402ms where it used to report 552. That looked like
the correction the audit predicted. It was not a number at all: doubling `MAX_ITERATIONS` doubled
it, 6,489 → 13,212 → 26,403 → 52,644. It was one trip round the loop times however many rounds the
cap allowed — a step count wearing a millisecond's label, and I had written it into
`solver-parity.test.ts` as a measurement.

**Both are the shape `docs/roadmaps/40-propose-from-the-canvas.md` already records**: a unit test checks that a value is
passed through faithfully, never whether the value is worth passing. Neither was findable by the
suite. One was findable by reading the product's own advice against its code, and the other by a
reviewer asking what happened to the numbers.

#### What shipped

**`queue.consumer-cannot-keep-up`.** A `compute.worker` offered 8,000 rps against a 500-rps
ceiling — saturated at sixteen times capacity, serving 475 — raised none of the fourteen rules.
The board actively misled: the broker in front reads `healthy` at 1% utilisation, so the node that
looks fine is the one the eye goes to. `queue.broker`'s own confidence note calls this "the lesson
this component exists to make visible", and it was not visible. It fires on `checkout.fan-out` from
2× and never on `ingest.write-path`, so the corpus demonstrates both arms.

**The retry budget, honoured** — as a mixture rather than a cap, which is the whole modelling
decision. A budget makes a client STOP retrying past a share of base traffic, so the population
splits: some requests get the policy, the rest get one attempt. Both `attemptMultiplier` and
`residualFailure` read that fraction from the same function, because capping only the load would
let a budget buy three attempts' worth of success while paying for one and a half attempts' worth
of traffic. A budget spends availability to buy back load, and the test recovers the fraction from
one side to reproduce the other.

**Latency into the fixed point.** Load was iterated because retries make it self-referential; a
synchronous cycle makes the WAIT self-referential the same way and got a one-shot walk with a
guard. The asymmetry was historical. What the change is worth showed up on a three-hop ring with
one timeout, not on the two-node loop the first attempt used: 280.6 → 509.5ms at the entry, the
floor low by 81%. The old walk charged the return hop nothing, so three hops came out nearly equal
where each must strictly exceed the next. Divergent cycles keep their numbers exactly and gain an
error that says the wait is unbounded; a cycle with a timeout settles in seven rounds and reports
nothing, where the old floor warning fired on every cycle including well-defined ones.

**Per-segment waits, published and surfaced.** `edgeSegmentLoads` had computed a per-segment,
per-track wait since the walk gained two quantile tracks, and `criticalEdges` was keyed by
`(edge, segment, track)` the whole time — then both were collapsed to the worst segment. The
surface shipped with the fields deliberately: `bySegment` has live readers on the board, but
nothing rendered the per-segment figures, so adding a field and stopping would have been the same
shape as everything above.

**A retried call's tail.** `E[attempts] × the track's quantile` is a mean multiplied by a
quantile. Two errors rode on it in opposite directions — sum-of-quantiles beats quantile-of-sum,
and the mean attempt count is not the tail attempt count — so the audit's guess that this was a
systematic understatement was half right: +39% without a timeout, −22% with a tight one.

The obvious fix is worse where the design is CORRECT. Moment-matching the whole total to one
log-normal helps without a timeout and hurts with one, because a truncated total clusters at `T`,
`2T`, `3T` and one log-normal smooths that into a tail it does not have. An edge retrying without
a timeout already fires `retry.without-timeout`; the timeout case is the configuration the tool
recommends. What works keeps `N` discrete and smooths the sum: 8.0% → 2.0% mean error against
simulation, worst case 39% → 6%.

#### The one that closed

`1/(1−ρ)` on both quantiles was called "exact". It is exact for M/M/1, whose sojourn time is
exponential; this model's service time is log-normal. So the tail width really does stay fixed
while reality widens it — the premise held.

The conclusion did not. Two errors cancel: the M/M/1 factor assumes service as variable as an
exponential and every shipped component is less so, which overstates, while the fixed width
understates. Setting the two equal gives `1.5σ² − 2.3263σ + 0.834 = 0`, roots at 0.563 and 0.988 —
and the registry's three shape parameters are 0.568, 0.770 and 0.596, all inside. The cancellation
is structural for the range a plausible service time has, and it predicts which component drifts
most. It does.

Simulated, a timeout set at the p99 fires within half a percentage point of its calibrated 1% at
every load to 0.95. What is genuinely wrong is the p50, high by 15–73%, and the mean with it — both
feeding occupancy, both overstating, which is the direction asked for. Closed with a trigger rather
than a date: re-ask if a component ships with `σ` outside those roots.

#### And it re-ranked two items it did not answer

O1's cliff is real and on the wrong track — measured, nothing in the corpus is near the p99 gate
and `feed/cdn-edge` sits a tenth from the p50's, on a number already 73% high. O5 got riskier
rather than cheapest: a fleet-aware factor is smaller for large fleets, which changes the scale
error and breaks the cancellation the p99 depends on.

`docs/evidence/scope-solver-opportunities.md` carries the measurements, the cost of each road not
taken, and triggers instead of dates.

---

## A quality pass, and the two renames that corrupted what they were auditing

Not a phase. `packages/kzkt/src/simulation` read for readability rather than for behaviour, and
the findings were mostly about prose — which turned out to be where the damage was.

#### Twenty sentences, and the commit that broke them said it had not

`1c23c92` — "retire `own`, and name the ref lookup it hid" — renamed the walk's local `own` to
`nodeP99`, correctly, and closed with _"Prose is untouched. 627 uses of 'own' as ordinary English
are doing real work."_ It was not. The replacement ran across comments too, so the solver's
densest documentation read "furthest past its nodeP99 ceiling", "a shedding node's nodeP99 failure
rate", "All `settle` can answer on its nodeP99".

`e3a8713`, another naming audit, left `totalOffered` spelled `totalFromfered` — an `Of`→`From`
sweep that caught the middle of a word. Both survived because nothing reads a comment or a
local's spelling, which is the gap a readability pass exists for and the reason it cannot be a
lint rule.

#### CS015, and a threshold that was measured rather than chosen

Two functions in the audit's own work had five parameters with three bare numbers among them, and
generalising that into a rule took three attempts. Measured across 941 functions: counting
PRIMITIVES flags `smallestClearingCapacity`, whose lone number cannot be swapped with anything;
counting adjacency flags `clamp(value, min, max)`; counting arity flags `renderEdges`, whose
eleven parameters are eleven distinct object types the compiler already checks. **Four parameters
sharing one type** flags nine, of which eight are functions nobody can call from memory.

Both rejected shapes are recorded in the rule's own docstring, because _why not length_ is the
part somebody would otherwise re-derive wrong.

#### A param the component does not declare is read by nothing, silently

Found by building a 17-node design whose title said "a hot partition" and whose `keySkew` the
model ignored. Mutation-checked: `shardCount: 64`, `keySkew: 1` and a key called `nonsenseKey`
produced numbers identical in every digit across five rungs of the traffic ladder.

`cache.redis` declares exactly `hitRate` and `notes`. The design parsed, passed
`findIntegrityProblems`, passed `kzkt check`, and drew a board with no mark on it. `applyField`
drops an override the component has nowhere to put ON PURPOSE — fabricating a `sharding` block to
hold one would hide a registry bug — and the half that was missing was the part where somebody is
told. `paramProblems` is `portProblems` with a different noun, and it found three real problems in
the golden corpus, one of them a singular-for-plural typo (`note` for `notes`) that had been
sitting in a golden file.

---

## Sharding — a question about one rule's wording, followed down to `toCapacity`

Not a phase. It began with `cache.on-write-path` telling a reader that "every one of those writes
still reaches the datastore behind it" on a cache with nothing behind it, and ended two breaking
solver changes later. Four steps, and each was only visible once the one before it had been
measured rather than argued. `docs/evidence/scope-sharding.md` carries the evidence.

#### The first answer was that the registry could not say what the user meant

A cache with nothing behind it is not a cache — it is a store, and writes into it have nowhere to
go. The rule observed the shape correctly; what was incomplete was its repair, which said "route
writes straight at the store" and assumed the thing a cache normally has.

`cache.yaml`'s own fourth caveat had said so since it was written: _"Does NOT model the same engine
used for locks, counters or sessions — that load is all misses, and putting it here hides most of
it behind the hit rate."_ The registry knew, documented it, and offered nowhere to go. So
`storage.keyvalue` — the cache's numbers with a `datastore` archetype and no hit rate — and
`NodePredicate.hasDownstream`, the one predicate about graph SHAPE, deliberately a boolean rather
than a degree. `cache.is-the-store` takes the terminal case with the repair the first rule could
not give.

#### Then a reservation that turned out to be an identity

The write multiplier charges each write against every replica, which reads as a device producing
the right capacity through a ratio describing no actual machine. It is not one:

```
(reads + writes × N) / (N × rpsPerReplica)  =  (writes + reads / N) / rpsPerReplica
```

The right-hand side is the one box that takes every write plus its 1/N share of the reads. So
`utilisation` on an unsharded store is the BUSIEST replica's, exactly — identical to twelve
decimal places at every fleet size and every mix. `tests/node.test.ts` pins it now, because an
algebraic identity nobody has checked is one somebody later simplifies away.

#### The obvious repair was wrong, and measuring is what showed it

`shardCount: 4` binds at four replicas, so raise the default — except `feed.read-path` is the only
shipped design that sets `keySkew`, it is tuned against that 4, and at 64 shards it reports 243ms
and 23% errors AT REST. The cliff was not the number's fault.

#### It was the formula's, and the fix is one line

`effectiveRps = evenKeyRps / (shardCount × hottestShardShare)` took one shard's ceiling as the
fleet's throughput split evenly among partitions. That is right exactly where the leader bound
binds, because there `evenKeyRps / shardCount` IS `rpsPerReplica` — and wrong wherever there are
more partitions than machines, which is the ordinary deployment.

Worked by hand on the design that found it: 2 machines, 4 partitions, 12,000/s each, 88.75% of
traffic on one partition. That partition shares its box with one quiet one, so the busy machine
does 92.5% of the work and the store saturates near **12,973/s**. The shipped model said **6,761**
— 48% low. `min(evenKeyRps, rpsPerReplica / hottestShardShare)` says 13,521, 4% high, because it
credits the hot partition with the whole box rather than the box minus its co-tenant.

**One node in the entire corpus moved**, and it was the one `feed.read-path` is about. Its lesson
had been resting on the store being under-reported: at 6,761 the store was weaker than the app
server in front of it and gave way first. Reported honestly, `feed` — 4 replicas, 12,000 rps — is
the design's actual bottleneck, saturating and shedding before the hot partition can bind. The old
formula was hiding where that design really broke. It is re-derived rather than re-pinned: `feed`
to 8 replicas, 2,000 rps to 4,000, `keySkew` untouched.

#### And then the same reading applied to reads, which it should never have been

Eight machines over one partition reach 96,000/s; over two, 24,000; over four, 48,000; over eight,
96,000 again. **Splitting a store into two partitions quartered its read capacity.** Two readings
of who serves a read lived in one function — leader-only for sharded stores, any-replica for
unsharded ones — and the exemption is where the discontinuity lived.

It unifies on `copiesPerShard = replicas / shardCount`. A partition is readable from all its
copies, so the read ceiling is `copies × rpsPerReplica`; a write is applied to all of them, so the
write multiplier IS `copies`. The same number read in opposite directions, which is why the
`shardCount === 1` special case existed twice, in `writeCostMultiplier` and `toCapacity`, pointing
opposite ways — and now exists nowhere. `Capacity.evenKeyRps` went with it: without a leader bound
on reads, what an even key can reach IS the fleet's own total.

Measured before it was taken, and the measurement is the argument: **write capacity does not move
at any combination of replicas, shards and skew**. Purely a read-side correction, 2 of 31
datastores across every shipped design, both in the at-scale fixtures, all three shipped scenarios
identical to the digit.

#### Three things it found on the way

**A live defect, mine, one commit old.** `design/fix.ts` carried a second copy of the capacity
formula and the first change had not updated it — so the fix resolver and the solver disagreed
about capacity, which is the one thing a resolver must not do: it searches for a replica count
that clears a finding the solver raised. Every fixture happened to sit where the two forms agree.
It calls `toCapacity` now, and there is one formula.

**A better lesson than either formula before it.** Replicas relieve a hot partition only once
there are more of them than partitions: on a four-partition store the second, third and fourth
machine do nothing for the hot one, and the eighth is the first that gives it a second copy.
`docs/reference/SCHEMA.md` says `keySkew` "makes 'just add replicas' visibly fail" — true in the range
anyone is in, false past it, and neither earlier formula could express the difference. I asserted
both unqualified versions during the day before the measurement caught up.

**A fixture whose premise was wrong.** `edge-caller-wait`'s fan-out case ran a 24-replica store at
200% utilisation and called its congested 180ms "fast", because the leader bound was ignoring
twenty of its machines. The reversal it demonstrated was real and its stated reason was not. Both
stores are healthy in it now, and the fan-out does the work alone — which is the claim the test
was always making.

#### And two complaints that did not survive being checked

The scoping note said `shardCount` and `keySkew` lacked confidence tiers. `confidence` cannot key
a sharding field, and that is argued rather than missing — `CITED_CAPACITY_FIELDS` covers the four
measured numbers on the grounds that "structural fields describe configuration rather than measured
behaviour", and the reverse check would REJECT a citation for a field the component does not set at
the top level.

It also said `keySkew`'s label reads as _how uneven_ while meaning _what share the worst one takes_.
Three of the four components already said "fraction of traffic landing on the hottest shard beyond
an even split", which is exactly right. The vague one was `storage.keyvalue`'s — written earlier in
this same investigation.

---

## A network hop stops being free, and a version bump that nearly cost every annotation

`ROADMAP.md` sequenced three things the sizing claim could not yet support and put this one
first, on the grounds that it "falsifies something already promised" rather than merely
leaving something new unsupported. The promise is "sync chains that can't meet a latency
budget", and the same design in one rack and split across an ocean solved to the same p99 —
a Dublin-to-Virginia sync chain reported 93.7ms, and so did the same chain in one rack,
because nothing in a `Design` could say a hop cost anything.

`Edge.networkMs` — scalar, absent means zero. A three-hop chain at 70ms a hop reports
264.9ms against the same chain's 124.9ms in one rack, and the two priced hops are exactly
140ms apart.

#### The arithmetic is a shift, and putting it in the right place made three things exact

A constant moves a distribution without stretching it, which is why none of this needed an
approximation and why every piece of it landed as an equality rather than a fit:

- **The timeout threshold**, because `P(rtt + X > T) = P(X > T − rtt)`. The shift goes on
  the THRESHOLD rather than on the pair, and that is the load-bearing choice: a log-normal
  refitted to a shifted pair is a different distribution, where reading the same one at a
  different point is the same distribution.
- **Fan-out**, because `max(rtt + Xᵢ) = rtt + max(Xᵢ)`. So `maxOfN` still runs on the
  target's own pair and the wire goes on afterwards, which is what let both call sites —
  the walk and the `EdgeState` reconstruction — pick it up without either being told.
- **The retried convolution**, because a shift leaves the variance alone. `attemptMoments`
  truncates at what the budget leaves, then adds the wire back to the mean only.

**It is spent inside `timeoutMs`, not added to it**, and that is the whole interest of the
feature. A caller's timer starts when it sends, so the budget bounds the round trip — which
means the same chain under a 100ms budget is fine in one rack and times out **100% of the
time** across an ocean. That is a structural finding about a real and boring mistake: a
timeout measured in one region and then deployed across the Atlantic.

#### A `NaN` that arrives as a zero

`attemptMoments` needed a guard for a budget shorter than the round trip, because the cap on
the service's own draw goes negative and `Math.log` of a negative number is `NaN`. The
mutation test for it is the part worth keeping: removing the guard does not produce a visible
`NaN`, it produces **zero** — `NaN < quantile` is false at every bisection step, so the
bracket never leaves its floor and a call that spends its entire budget three times over is
reported as free. A visible `NaN` would have been the kinder failure. Five of six mutations
were caught by the tests as first written; this was the sixth, and it was the only one whose
absence was silent.

#### The version bump, and the rule it nearly broke

`FORMAT.md` §8.1 rule 0 is "the schema bumps for every addition", so this is `sdc/design@3`
— and §8.2 says a writer emits the lowest version able to express what a document contains,
so the four shipped designs still write `@2` and only the maximal fixture moved. **§8.2 had
been true by accident**: with one version there was nothing to choose, and the writer wrote a
literal. It is a function now, and each version adds one clause.

Then `tests/format/text.test.ts` failed at module load, which was the useful part of the day.
§8.4 drops a document's source position map when it is migrated, on the sound reasoning that
a migration rewrites values and the positions no longer describe the file. An optional field
makes every `@2` file migrate — so **every file in the world would have lost its `kzkt check`
annotations, on the day an unrelated field shipped**. The rule was too strong, and it was too
strong in the direction that costs users something.

**A step that moves nothing is not a migration.** The runner tests the result by reference:
a step that transforms builds a new object, one that does not returns its argument. So an
identity version reports no `migratedFrom`, keeps its positions, and — per §8.2 — is right to
keep declaring the version it declares. Conservative in the safe direction: a
rebuilt-but-identical value loses positions, which is a lost annotation rather than a wrong
one. Most additions are optional fields, so the identity step is the ordinary case and this
would have bitten again at `@4`.

#### And the writer that dropped it silently

`edgeValue` maps a domain edge to its document form field by field, and adding a field to the
schema does not add it there. The round trip lost `networkMs` and — because `lowestSchemaLine`
reads the document rather than the design — the file confidently declared `@2` while carrying
a `@3` field. Caught by the test that exists for exactly this, `"states every field the schema
declares, so the maximal design cannot rot"`, which compares the emitted keys against
`Edge.shape`. The reverse direction is a spread and needed nothing.

#### What it looks like

Two surfaces, and both were checked in the running app rather than only in assertions — the
Phase 40 rule, that a unit test asks whether a value passed through faithfully and never
whether it was worth passing. The edge hover panel gains a `network` row that reads
`same rack` when nothing declared one, because that panel's rule is that an absence is a row.
The inspector gains a scalar `Network (ms)` field beside `Mode` rather than in the per-segment
list — a "Network · Reads" box next to a "Network · Writes" box would be inviting somebody to
say their writes take a longer route than their reads to the same replica.

The `timeout` row goes amber when the budget is at or inside the round trip, which is the one
pairing that cannot work rather than a heuristic. Driving it: 70ms on one edge of
`checkout.fan-out` moved the headline 84.3ms → 154ms; a 50ms timeout on top took errors to 35%
and the scenario from 2/2 to 1/2, because the segment that edge carries is 35% of the traffic
and all of it now fails. Undo worked without being written, since a network cost is an
ordinary `patchEdge` (invariant 8).

---

## A measured tail gets somewhere to go, and a rename that had to reach old files

Second of the three the sizing claim was sequenced behind. The tool read both quantiles out
of an OTLP export and could write neither: the `serviceTimeMs` param took ONE number, and
the resolver scaled the registry's own p99/p50 ratio on top of it. So a measured median made
the model invent a tail — and measured tails run flatter than generic shapes, so a service
whose real ratio is 1.5 was handed the app server's 3.75.

#### The four cases, and the one that keeps every old design still

`serviceTimeP50Ms` and `serviceTimeP99Ms`, resolved together:

| stated  | p50              | p99                       |
| ------- | ---------------- | ------------------------- |
| neither | registry default | registry default          |
| p50     | as stated        | scaled, keeping the ratio |
| p99     | registry default | as stated                 |
| both    | as stated        | as stated                 |

The second row is the old behaviour, unchanged and still right — somebody tuning a leaner
handler shifts the whole curve. What changed is that a **stated** p99 replaces the ratio
rather than being scaled by it, because a measurement is not a correction to an assumption.

**The order-independence is structural rather than a convention to remember.** Params fold in
registry-declared order, so a component listing its p99 above its p50 would have had the
p50's scaling overwrite a stated tail. The fix was to collect every override before applying
any, and give both fields ONE arm that rebuilds the whole pair — whichever runs last computes
the same answer. A comment would have been the other option and would have rotted.

#### The rename, and why the format owns it

`serviceTimeMs` meant the p50 and never said so, which is the confusion that let all of the
above happen quietly. Renaming it is a REGISTRY change — `FORMAT.md` §5.3 says param keys are
registry references and the format does not enumerate them — but it lands in files somebody
wrote last year, and `assertDesignIntegrity` reports a key nothing resolves while the solver
quietly substitutes the component's default. A design left at the old spelling means less
than it did.

So the format owns it: `sdc/design@4`, with a migration that renames the key under `params`
and under `provenance`. Missing the second would have been worse than losing the claim — a
`measured` source stranded on a param that no longer exists reports a measurement for a
number the registry supplied.

**And it is the first step in the chain that actually transforms a document**, which is what
made yesterday's `Migration` contract earn itself immediately. `@2 → @3` is identity; this one
moves a document that named the key and returns its argument for every document that did not.
The two get different answers from §8.4: one loses its positions and reports `migratedFrom`,
the other keeps both. I wrote the step wrong the first time — rebuilding unconditionally — and
every `@2` file in the world would have lost its `kzkt check` annotations.

#### The importer writes it now, and `provenance` stops being decorative

An import is somebody supplying measured figures from spans their own system emitted, which
is precisely the condition `ROADMAP.md` makes the sizing claim conditional on. It writes both
halves and marks them `measured`.

Two guards, and both are about the flattering direction. A quantile that measured **zero** is
not written — zero here is clock skew clamped, or a span nobody timed, and claiming a service
does no work is a stronger claim than the registry's guess and a worse one. And a **p99 from
fewer than a hundred spans** is not written either: nearest-rank puts it at `floor(n × 0.99)`,
so below a hundred it is the slowest span you happened to catch, which reads faster than the
real tail. The median has no such bias and carries no threshold.

`provenance` has been in the schema since `@1`, written by both importers, and read by
nothing — `ROADMAP.md` called it "the mechanism for saying which is which" while it had no
user-visible half at all. The inspector draws a mark beside the field now, so a design where
the store was measured and the app server was guessed says so per figure, which is the only
form the conditional claim can take.

#### What looking at it was worth

Driven rather than only asserted. A 400-trace export of `gateway → orders` plus an `audit`
service appearing in twelve of them: gateway comes back 5/41ms against the registry's 12/45,
audit's median is measured and its tail is not — and the preview says `tail not applied` on
that row rather than leaving a reader to work out why two rows behaved differently.

Two things only the running product could have told me. The first mark was a `size-3` ruler
and it was a smudge; the second was a text badge and read as a label rather than a source.
Neither is something a test asks about.

---

## A fleet that answers the traffic, and the wall it stops hiding

Third of the three the sizing claim was sequenced behind, and the only one where the fix was
not the thing the entry named. `ROADMAP.md` complained that `costUnits` never moved with
load — but a fixed fleet's bill genuinely does not move, so the number was right and the
MODEL was missing a mode. Every node in every design was a fixed fleet, answering a spike by
shedding, which is the opposite of how most deployments answer one.

`Node.autoscale` is opt-in and absent means fixed, so the whole corpus is bit-identical
until a design says otherwise.

#### What the scaler is not allowed to see

`scaledReplicas` sizes for the offered load against a per-replica rate at a target
utilisation — a planner's arithmetic. It does NOT read the shard-penalised `effectiveRps`
that `toCapacity` computes, and that blindness is the load-bearing decision:

- Feeding the penalised figure back would scale to the ceiling forever, chasing a
  utilisation more machines cannot lower. Neither what an autoscaler does nor anything
  anyone would recognise.
- Sizing for the traffic instead means a hot-partition store scales to a sensible count and
  **still saturates**, which is what actually happens to people and keeps the finding.

Offered rather than served, for a symmetrical reason: a shedding fleet serves less than it
is asked for, so scaling on served would hold the shedding steady — the thing that would
justify more machines is exactly what the shedding suppresses.

#### The wall stops hiding behind the tier in front of it

This is what the feature is worth, and it is not that the numbers improve. Driving
`ingest.write-path` to 9.5× on the board: the gateway grows ×2 → ×5 and the API tier ×6 →
×23, both comfortable, and the single red figure on the whole board is the event store at
384% on the one replica it will always have. At a fixed fleet every one of those tiers is
red and the reader has to guess which to touch.

The chain fixture says the same thing in one assertion: **you can pay 24% more for 24% less
latency and not fix a single error**, because `db` is one replica behind a fan-out of three.
A decision somebody can act on, where two saturated tiers was a shrug.

#### The retune, and the number that got worse

All three starters with a fleet now autoscale their stateless tiers. Every pinned assertion
in `scenario-solve.test.ts` survived untouched, which was not luck: the lessons live at
1×–4×, where the fleets sit at their floor and the arithmetic is the one it always was.

What did move is past that, and one of them moved the wrong way. `checkout.fan-out` at 16×
goes from 86.1% errors to **96.5%** — because `orders` was at 160% and shedding, so it had
been an accidental load shedder, and scaling it sends `records` from 76k to 149k offered.
Removing a bottleneck and finding the next one worse is a real and well-documented thing to
do to a system; the scenario is called "the checkout that retries itself down", so a bigger
storm is its own lesson rather than a contradiction of it. Recorded because a shipped
scenario reading worse at high traffic is the kind of thing that looks like a defect later.

#### Two things found by using it

`tests/verdict.test.ts` asserted a cost delta of exactly zero between 1× and 8×, on a comment
reading _"the starter's fleet is fixed regardless of `trafficFactor`"_. True of every design
in the corpus, and precisely what this removes. It is two tests now — one pinning that the
same traffic bills the same, one pinning that different traffic does not.

And the card's stepper. The face shows the fleet that RAN, because a card reading ×6 while
the solver charged for ×23 is the UI implying something the model does not say — but the
stepper sets `replicas`, the floor, which is then not on the card at all. One control, two
numbers, one of them invisible. The stepper is suppressed on an autoscaled node and the
count stays a reading, which is the card's own rule about exactly one editable row.

`node.ts` crossed its 1000-line budget on the way and was split at the section marker it had
already drawn: capacity on one side, the settled answer on the other, `SettledNode` the whole
of the contract between them.

---

## The retune, once — and the number it was waiting on was the workload

`scope-corpus-retune.md` was written in the morning to defer this, on a rule worth keeping: land
a model mechanism whenever it is ready, because one that declares nothing is additive and provably
so, and land the numbers that move the corpus in one pass, because a number never is. By the
afternoon the audit's un-landed items were in and the model had stopped moving, so the pass ran.
Three things went in, each diffed over every settled figure in the corpus before the next.

#### The drain's other half, and the half of it that was wrong

Audit item 19 said: charge writes on the drain as well. The row carried a measurement — checkout's
headline p50 at 8× from 397ms to 767ms — and the first thing this pass did was reproduce it
exactly, forty-six figures, so the record could say what it was. It was the replication
multiplier applied to the drain: every write counted once per copy, on a store that had declared
no write time at all, doubling the plateau of a two-replica ledger.

That is the reading item 7 had just ruled out. A queue is per replica — twice the machines is
twice the queue and the same drain time — so the copies say how full the FLEET is, and a wall
clock on one machine does not run slower for the copies the other machines apply. What a write
does to a drain is take longer, and what replication does is change which requests one machine's
queue holds: every write, and its share of the reads. `queuedServiceRatio` is that — the write's
duration, weighted by the share of one machine's queue that is writes, and that share weighted by
copies — and with no write time declared it is exactly 1 at any replica count. Byte-identical on
the corpus, which is the property that let it land before the number rather than with it.

Reading the drain's second reader found it had drifted twice. `design/fix.ts` still replayed the
fleet-sized queue over the reachable rate — the reading the walk gave up that morning — and
charged a candidate for replication alone, with no duration axis. A fix on a store with a declared
write time would have searched for a replica count the board disagreed with, which is exactly
the failure the one-expression rule on `nodeLatencyMs` exists to prevent, one function over.

#### The first declared number, and what it found

`storage.sql` at `writeServiceTimeMs: { p50: 12, p99: 64 }` — twice the read, the conservative
end of a commit and an fsync, and explicitly not the replica ack, which is already charged as
capacity. Checkout on the old mix did what the morning's table said: quiet to 2×, apart at 2.5×.

And `feed.read-path`'s `authors` reported 64ms of service on a store its writes never reach. The
walk answers every (node, segment) pair, and has to — a retry path or a cycle seed may need a
segment nothing currently flows through — and the card took the maximum over all of them, so the
write segment `carries` keeps off that node owned its figure. Nothing could see this while every
segment cost the same at a node, which is the whole reason it survived: **an additive mechanism
is provably harmless and provably untested in the same breath.** The write-time field shipped
with a test that a solve is byte-identical with it absent, and that test is true and says nothing
about what happens once it is present. Eighteen figures, all that node, and the headline reads the
arriving segments now.

#### The workload was the wrong number

At 35% orders the scenario has exactly the shape it was authored with — quiet at 4×, apart from
4.5×, 17% errors at 6× and 68% at 8× — with no component and no replica count touched, and the p99
near 900ms past the cliff is the ledger's queue of commits draining at a write's pace. Two thirds
of a checkout's requests being order writes was never a mix anybody runs; it lasted because a
write cost what a read cost, so nothing depended on which way the split went.

The 4× rung sits at 89.86% on a ledger that sheds above 90%, and sheds from 4.1×. Recorded rather
than tuned away: that figure is arithmetic on declared rates with no fit and no retry in it, so it
does not drift the way a fitted quantile does, and on the nine-rung ladder 30% and 35% read the
same. A reader dragging the slider past 4× sees the ledger's gauge at its tick before anything
fails, which is the trap the brief is about.

Net across the corpus: no grade moved. Six pins in `tests/solve.test.ts` built on the registry's
SQL store now carry its 2× — the same properties at a new level — and the scenario log's resting
p99 went from 89ms to 117ms, which is the one figure a user would notice.

---

---

## Phases 19–43 — the arc, decomposed

**Scoped 2026-08-19.** Twenty-five phases. `docs/evidence/git-native.md` carries the full table with
sizes, dependencies and the parallel track; `docs/roadmaps/19-the-file-format.md`, `-22.md` and `-23.md`
are written in full. The rest have investigator notes and become milestone docs as they are
picked up.

The decomposition came from seven parallel investigations of the actual code, and three of
its findings changed the plan rather than filling it in.

**Multiplayer now comes out before the package move** (20–21, then 22). The move is a wide
mechanical diff that has to read as "files moved, behaviour identical", and deleting
realtime first takes about 2,000 lines and eight test files out of what it carries — and
stops it relocating `store.ts` and `reconcile.ts` two phases before they are gutted.

**Demolition II was one slice and is six phases, two of which come after repo-connect.**
Designs exist only in `designs.design` and there is no export path, so migration must run
while the tables still exist. The original ordering — Postgres deleted, then designs
migrated — was impossible.

**Git notes are out.** The command log was to attach as `refs/notes/kzkt`; notes are not in
the default fetch refspec, GitHub has not rendered them since 2014 and has no notes API,
GitLab has none at all, and each write costs four or five requests against a budget that
turns out to be 500 an hour rather than 5,000. A tracked `.kzkt/log/` file wins on every
one of those.

Three phases are written in full: **19** the file format, **22** the engine moves into a
package, **23** `kzkt check`. Seven phases run parallel to the spine — the GitLab reporter,
three small demolitions, provenance, node threads and patch-out.

One finding is a live defect rather than a plan change, recorded under Not scheduled below.

## Next up, not started

- ~~**Retune the scenarios, once, against a model that has stopped moving.**~~ _(Queued
  2026-09-03; **landed the same day.**)_

  Every solver change that moves a number forces a scenario re-measure, and `checkout.fan-out`'s
  cliff had already moved twice for that reason — 4x→8x as authored, 4x→6x once a write was charged
  to every replica, and 2x→3x under a write duration on the SQL store. Each move rewrote the
  scenario's measured note and between two and eight pinned assertions.

  **The rule that came out of it, and it held: land model mechanisms whenever they are ready, land
  the numbers that move the corpus in one pass.** A mechanism declaring nothing is additive by
  construction and provably so — `Capacity.writeServiceTimeMs` shipped with a test asserting a
  solve is byte-identical with it absent. A number is never additive.

  What the one pass was: the drain's other half (audit item 19, as the write's DURATION and not the
  replication multiplier — the 767ms the audit row carried was the copies on a per-machine wall
  clock, reproduced and declined), `storage.sql` declaring a write at twice a read, and **checkout's
  65% write share, which was the wrong number**: at 35% the scenario has the shape it was authored
  with, quiet at 4x and apart from 4.5x, and no grade in the corpus moved net. The first declared
  number also found two defects that 2,014 passing tests could not see while every segment cost the
  same — a segment `carries` keeps off a node owning that node's card, and the fix resolver replaying
  a drain the walk had given up. `docs/evidence/scope-corpus-retune.md` has each step's diff. What
  stays queued behind the same gate is unchanged: a capacity-only write cost for `storage.search`
  and `storage.vector`, `storage.nosql`'s quorum, `storage.object`'s rate, and per-segment cost
  within a kind.

  Queued behind the same gate: a capacity-only write cost for `storage.search` and `storage.vector`,
  whose indexing is asynchronous so the latency does not move; whether `storage.nosql` can declare
  one without double-counting its quorum; and per-segment cost WITHIN a kind, which is the larger
  half and unreachable today.

## Not scheduled

Deliberately unsequenced until earlier phases settle — listing them here so they
are not mistaken for oversights.

- ~~**`diffDesigns` is blind to `setTitle`.**~~ — **fixed 2026-08-19.** Renaming a design
  produced an empty diff, so the panel printed "this is the same design" — the one answer
  its own comment says it must never get wrong. `DesignDiff` now carries `titleChanged`.

  The interesting half was the guard. `tests/design-diff.test.ts` checked coverage against
  a **hand-written** list of eleven command arms against a union of fourteen, so `setTitle`,
  `unsetParam` and `unsetLayout` had each been added without it noticing — precisely the
  failure its own comment described. It is a `Record` keyed by the op union now, so a new
  arm is a missing key and a missing key does not compile. Verified by removing `setTitle`
  from it: the file stops type-checking.

  The exclusions are proved rather than asserted, too. `move` and `unsetLayout` are left out
  because layout cannot move the canonical form, and a second test now demonstrates that
  instead of a comment claiming it — checked by letting `layout` into the canonical form and
  watching it fail.

- ~~**`DesignDiff.impact` is declared and never used.**~~ — **deleted 2026-08-19.** It typed
  a solved before/after that nothing ever wrote, and the module doc explained at length how a
  caller would attach it. No caller ever did — `design-diff.tsx` computes the same thing as a
  SIBLING of the diff rather than a field on it, which is the better shape and the one that
  actually shipped.

  Deleting it took `SolveResult` and `WorkloadSpec` with it: they were imported into the
  structural differ for that field alone, so `design/diff.ts` no longer reaches into
  `@/simulation` at all. What changed between two designs and what that change DID are
  separate questions, and only the second one needs a workload.

  Phase 38's PR view still wants both together — it should compose them where it lives, the
  way the popover already does, rather than embedding a solver-shaped field in a pure
  structural diff.

- ~~**`Provenance` puts a wall-clock timestamp inside the canonical form.**~~ — **fixed
  2026-08-19 by deleting `createdAt`.** Both importers stamped the import's own clock,
  `canonicalDesignForm` excludes only `layout`, and `solveKey` is built from it — so one
  manifest set imported twice produced two designs that compared as different and missed
  the solve cache, for a reason that was not semantic.

  ISO formatting was not the issue and never had been: both call sites already passed
  `new Date().toISOString()`. A wall clock breaks identity in any format.

  Dropped rather than excluded from the canonical form, because the field could not have
  earned its cost — its own comment admitted it recorded when the IMPORT ran rather than
  when the value was observed, so it could never answer how stale a measurement was, the
  only question a date there would be for. `source: "measured" | "derived"` stays, being
  the half that says something. `import-manifests.ts` called `createdAt` "the only other
  clock here", so both importers are pure functions of their inputs again and the `now`
  parameter is gone from them and from every caller. The determinism test compares
  canonical forms now, which is what a reintroduced clock would break.

- ~~**A held-connection archetype, and a coordination store.**~~ **Half shipped, half deleted — see the record below.** Found by trying to model KZKT
  itself during Phase 17 and failing, which is worth recording precisely because the tool's
  claim is that it is for real systems rather than interview practice.

  The request path models fine — browser, CDN, Next server, Postgres. Two things do not.
  **A WebSocket is a held slot, not a rate**, and the whole engine propagates rates. It is
  nearly expressible as a service request with a very long service time, except
  `serviceTimeMs` is capped at 2000 in the schema and a room's `maxDuration` is 1,800,000 —
  off by three orders of magnitude, and the cap is right for a request handler. So the
  dominant capacity fact about this app, how many concurrent editors one instance holds,
  is exactly what the model cannot say. **And Redis is not a cache here.** `cache.redis` is
  the `cache` archetype, which is about hit rate and absorbed reads; this Redis absorbs
  nothing and is a coordination store plus a message bus. Splitting it across `cache.redis`
  and `stream.log` describes neither half.

  Two separable pieces of work: an archetype whose capacity is measured in concurrent
  connections rather than requests per second, and a component for coordination state that
  is not pretending to be a cache. Adding an archetype is an engine change (invariant 9) and
  deliberately rare, so this needs a real case behind it — this is the first one, and the
  second should be found before either is built. Third-party calls with no scaling story of
  their own (Resend, the OAuth provider) are a smaller third gap noticed at the same time.

  **Re-tested 2026-08-16, before hunting for that second case: no archetype is needed, and
  the engine change is off.** Two mistakes in the diagnosis above.

  `serviceTimeMs` is not "capped at 2000 in the schema". The cap is a param bound in
  `registry/components/app-server.yaml`, which is the right bound for a request handler and
  says nothing about any other component; `SOLVER_FIELD_DOMAIN` allows the field up to
  Infinity. And modelling the socket as a `sync` edge is what put a 30-minute hold on the
  caller's latency budget — a browser holds a socket, it does not wait on one.

  Modelled as an `async` edge into a `service` whose `concurrency` is the socket ceiling and
  whose `serviceTimeMs` is the session length, the existing engine already gets it right:
  2000 slots held 1800s saturates just past the 1.11 joins/s Little's Law predicts, `status`
  moves healthy → queueing → saturated across that boundary, and the headline `system.p99`
  stays at 0.1s instead of the 2731s the `sync` version reported. Nothing in `simulation/`
  had to change to run any of that.

  So what is left is REGISTRY AUTHORING, which invariant 9 does not govern:

  - A held-connection component — same `service` archetype, param bounds that admit a
    session-length hold, and copy in connections and sessions rather than requests and
    service time.
  - A coordination-store component. This half survives, but as a copy problem rather than a
    modelling one: a `datastore` component carries the numbers fine, and what is wrong is
    that `cache.redis` is the only Redis-shaped thing in the registry while all three of its
    caveats — does not help writes, a stale hit is a hit, eviction bounds memory — are false
    of coordination state, which has no datastore behind it to be stale against.

  The `async` framing is worth writing into the held-connection component's own summary when
  it is authored. It is the whole difference between an honest headline and a nonsense one,
  and nothing in the UI would lead somebody to it.

  **Authored 2026-08-17. One half shipped, the other was built and deleted, and the engine
  change was back on after all — for a reason neither diagnosis above had found.**

  `compute.realtime` ships: `service` archetype, an `async` inbound default, connection and
  lifetime params in the ranges a session actually occupies, and the framing note above in
  its summary and caveats where a reader meets it. `realtime.held-connection-sync` argues
  with a `sync` edge into one and offers the flip as a one-click fix — the first rule that
  argues with a DEFAULT rather than with a mistake, since tripping it takes setting the edge
  back by hand.

  **The engine really did have a hole, just not the one that was looked for.** "Nothing in
  `simulation/` had to change" held only because the probe stated `rpsPerReplica` too.
  Utilisation is `offered / (replicas × rpsPerReplica)` and `concurrency` never enters it,
  so a component whose ceiling is slots had no way to say so: three configs with true
  ceilings of 0.56, 1.11 and 0.28 joins/s all reported identically, and a connection-count
  dial would have moved nothing. `withSolverDefaults` now derives the missing rate as
  `concurrency / serviceTimeMs` when a component states no `rpsPerReplica`. Blast radius is
  zero by construction — every other shipped component states one, and `overriddenCapacity`
  can only set that field, never remove it — and `solver-parity.test.ts` confirmed it,
  unchanged.

  **The coordination store was authored and then deleted the same day.** The test it failed:
  does it have a different KIND of ceiling? The realtime component does — slots held, a
  different unit, which is what forced the engine change. The coordination store does not.
  Strip its prose and it is `storage.nosql` with different numbers and no sharding: same
  archetype, same unit, nothing inexpressible without it, and the same SPOF rule already
  fires on the alternative. It is a USAGE PATTERN of an engine rather than a kind of thing,
  and the corpus is generic across engines on purpose. Its one real insight was kept where
  it costs nothing — a fourth caveat on `cache.redis` saying that lock, counter and session
  load is all misses, so modelling it there hides most of it behind the hit rate.

  **What the attempt did surface is a live gap, and it is not about Redis.** The model has
  no notion of a WRITE-SERIALISING PRIMARY: `nominalRps = rpsPerReplica × replicas`
  everywhere, so three read replicas triple your write throughput. `storage.sql` ships today
  with both halves of the contradiction in one sentence — "a single-writer relational store
  … capacity here scales with replicas the way any unsharded component's does". The fix has
  a natural home rather than needing an archetype: load is already a per-segment vector
  (invariant 2), `TrafficSegment.kind` already separates reads from writes, and the solver
  already spends that distinction on caches, since "a cache absorbing writes" was one of the
  three collapses the multi-segment work fixed. A capacity flag pointing the same mechanism
  at a datastore would let write segments take `rpsPerReplica × 1` while reads keep
  `× replicas`. ~~Unscheduled, and it moves solver numbers, so it needs sign-off before it is
  taken.~~ **Taken 2026-08-17, signed off, and it needed no schema field.**

  `writeCostMultiplier` charges a write to every replica rather than spreading it, so
  `utilisation` divides `reads + writes × replicas` rather than the plain total.
  `offeredRps` still reports what arrived — the weight is on the charge, not on the rate —
  and `effectiveRps` keeps the leader bound and the skew penalty it already carried, which
  is why this is arithmetic rather than a second notion of capacity.

  No schema field, because `shardCount` already distinguishes the case: `storage.sql`
  declares no `sharding` block and the other three datastores shard at four. It is the
  corpus's only unsharded datastore and so the only shipped component whose numbers move —
  four replicas under 20% writes go from 62.5% healthy to 100% saturated, which is the
  structural fact its own summary asserted while the arithmetic denied it. That summary is
  corrected, and it gained the caveat it always owed.

  **Parity is unchanged for three independent reasons**, any one sufficient: the corpus
  holds no unsharded datastore, `createDefaultWorkload` declares a single read segment, and
  every case runs its store at one replica. Recorded in the parity header.

  **The first version was wrong and a property test caught it.** Charging writes on sharded
  stores too double-counts the leader bound, which already stops replicas past one-per-shard
  adding capacity for anything: a four-shard store went from 83% to 100% utilisation when
  replicas went 4 → 8 under unchanged load — adding a machine increasing the work. The
  restriction to `shardCount === 1` is load-bearing, and "utilisation never rises with
  replicas, for every component at four write shares" is now asserted across the whole
  registry rather than at the examples someone thought of.

- ~~**Accessibility, measured for the first time (2026-08-18).**~~ — **measured and
  closed the same day.** Axe runs over every story and is set to `test: "error"`: a
  violation fails the suite, and therefore CI. It started at `"todo"` because this app had
  never been measured and starting at `"error"` on a fresh backlog offers two bad options —
  a permanently red check, or disabling rules to get green. The backlog was cleared by
  fixing it rather than by editing that line.

  Two findings, both in the app rather than in a story.

  **`aria-dialog-name` — every popover.** `PopoverContent` renders with `role="dialog"`,
  so the legend, the traffic control, the findings summary and the comparison panel each
  announced as an unnamed dialog. Each now carries an `aria-label`. _(An earlier draft of
  this entry said the fix was to point `aria-labelledby` at each panel's existing
  `PopoverTitle`. That was wrong: none of the four uses `PopoverTitle`, and none has a
  heading at all — these panels are deliberately dense, so a visible title would have been
  a design change rather than an accessibility fix.)_

  **`color-contrast` — the destructive button.** `variant="destructive"` measured
  **4.32:1** against the 4.5 floor. The cause was not the token: `globals.css` defines
  `dark` as `&`, so `dark:bg-destructive/20` applied unconditionally and beat the
  `bg-destructive/10` base, putting `--destructive` on a 20% tint of itself. The `dark:`
  overrides are gone from both `button.tsx` and `badge.tsx` and the tint is 10%.

  This is the variant the contrast pass of 2026-08-17 did not measure — that work raised
  the text tiers and the status ramp, and a button whose background is derived from its own
  foreground is not a pair anybody thinks to check. Worth noting for the next measurement:
  **Tailwind v4 composites opacity in oklab**, so an sRGB model of `bg-x/20` disagrees with
  what axe reads off the page. Measure, do not compute.

  Four further violations were artefacts of the stories themselves — unlabelled inputs, an
  unnamed icon trigger — and are fixed. `region` stays disabled: it fires on every story by
  construction, since a story renders one component with no page around it.

- Team mode and the ownership layer — the paid version, and the least explored. **Narrowed
  by Phase 14, not closed by it:** a _design_ now has collaborators and roles, which is the
  per-document half. Org-level ownership, team accounts and anything billed stay unscheduled
- ~~Import from a repo, IaC or OTel~~ — **narrowed and scoped as Phase 8** (Kubernetes
  manifests) **and Phase 10** (OTel traces), both closed. Terraform and source analysis
  stay unscheduled — see `docs/roadmaps/08-import-from-kubernetes-manifests.md` and `docs/roadmaps/10-import-from-opentelemetry-traces.md`
- LLM narration and grading. Explains and grades only; it never touches numbers
- ~~Registry validator CI~~ — landed early, as schema checks rather than a
  separate script. A contributor now sees the failure at build, not in review
- ~~Accounts and cloud save~~ — landed in Phase 1.5, well ahead of where a
  product-driven order would have put them
- ~~Sync and conflict resolution. Cloud save is explicit save/open, last write
  wins, and there is deliberately no CRDT~~ — **mostly landed across Phases 16 and 17,
  never as a phase of its own (struck 2026-08-17).** Every clause of the original had
  stopped being true: save is autosave rather than explicit save/open, and a write carries
  `expectedTip` so a moved log is refused with `"stale"` rather than overwriting. The
  client adopts the newer document itself and says so, instead of asking for a reload, and
  a dropped socket resumes through a bounded command buffer that admits when it cannot say
  what was missed. No CRDT, still deliberately — the locks are what make one editor per
  node enough.

  **The destructive half is closed too (2026-08-17).** A 409 used to be recovered by
  adopting the newer document and discarding whatever this client had not saved — its own
  comment admitted it, "unsaved edits here are gone", which is an odd thing for a document
  editor to say. `rebasedPatch` replays instead: seed to the server's document, then apply
  each unsaved command on top in the order it was made. What survives keeps its meaning,
  and what cannot be replayed is named rather than swallowed, because a command that
  vanishes quietly is the same failure in a politer form.

  Three details worth keeping. A dropped command does NOT stop the ones behind it — they
  are independent edits sharing a queue, and refusing the rest because one named a deleted
  node would throw away work for no reason. Replayed entries are renumbered above the
  server's tip, which is what keeps the next `expectedTip` correct rather than spuriously
  stale. And the message moved: the save path knows a write was refused and is the one
  place that cannot know what it cost, so the reporting lives where the answer is.

  Still not a merge and still no CRDT — two people on the same node resolve by whose write
  lands second, which is what the locks are for.

- ~~Sharing a design _to_ an account, as opposed to via a link~~ — **shipped as Phase 14**
  (struck 2026-08-17; the phase says it closes this entry and the entry was never struck)
- ~~Open-sourcing the schema as a format others build on~~ — **declined, 2026-08-07.**
  The schema-as-standard bet needed external adoption of the file format itself — a
  higher bar than registry-as-moat, whose evidence was already negative three phases in.
  See `docs/evidence/design-doc.md` §2. Whether the repo goes open at all, on credibility and portfolio
  value alone, was settled later as ADR-016

- ~~**Deploy a design to a provider, directly from KZKT**~~ (raised 2026-08-19) —
  **resolved the same day, into the git-native arc.** The reverse-the-arrow version won:
  deployment happens in the user's own pipeline via GitOps, as the arc's final slice,
  and rungs 3–4 (KZKT holding credentials and applying) are deferred indefinitely. The
  tension recorded below was real and is what shaped the answer — kept as the record.
  `docs/evidence/git-native.md`. The original entry: take the thing
  on the canvas and stand it up on AWS, or somewhere like it. Recorded as raised, and it is
  the one backlog entry that argues with the project's own positioning rather than merely
  being large — so the tension goes here beside it rather than being discovered later.

  **What it collides with.** `CLAUDE.md`'s first paragraph AS IT READ THEN: a reasoning tool,
  not a sizing tool, good enough to find a retry storm and not good enough to say twelve
  instances or fourteen, and _never let the UI imply otherwise_. That disclaimer was retired
  on 2026-08-31 and this entry is kept as written, because the argument below survives the
  claim it leaned on — and one of its observations became load-bearing on the way out.
  "Nothing in a `Design` names a region" was filed here as a reason not to deploy; it is now
  also the measured reason the tool cannot size a distributed system, since a cross-region
  sync chain is priced at exactly what an in-rack one is. Deploying is the strongest possible
  implication otherwise. The moment a design provisions something, every number in it
  becomes a claim about production — and these numbers are deliberately not that. The
  failure mode the positioning was written to avoid is someone checking a figure against
  reality; deploying doesn't just invite that check, it makes reality the figure.

  **And what the model does not contain.** Seven archetypes, on purpose (invariant 9) —
  `datastore` is RDS and DynamoDB and Aurora and neither. Nothing in a `Design` names a
  region, an AZ, a VPC, a subnet, a security group, an IAM role, an image, a secret or a
  health check, and all of them are required to stand anything up. So this is either
  inventing every one of them behind a default, which is how a stack ends up broken or
  open to the world, or putting them in the schema — at which point KZKT is an IaC tool
  with a diagram attached, competing with Terraform and Pulumi and CDK on their ground
  rather than on the solver, which is the only ground it wins on.

  **The version that keeps the value and drops the collision: reverse the arrow.** Phase 8
  imports Kubernetes manifests and Phase 10 imports OTel traces; Phases 12 and 13 can prove
  a fix and apply it. What is missing is the way back out — the fix written to the manifests
  it came from, as a patch. "Set a timeout of 340ms on `checkout → search`" is a change to a
  field the solver actually reasoned about, in a file the user already owns, and handing it
  over as a diff provisions nothing and claims nothing the engine cannot support. It closes
  the import loop instead of opening a deployment one, and it is a phase rather than a
  product pivot.

  If deployment is still wanted after that, the honest shape is **scaffold, never deploy**:
  emit a starting-point stack the user reads, owns and applies themselves, labelled as a
  starting point everywhere it appears. Even that needs the positioning re-argued on the
  record first — the same way the pitched camera and local-only mode were — because it is a
  change to what the tool claims, not a feature added to what it claims today.
