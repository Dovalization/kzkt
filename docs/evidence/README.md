# Evidence

What was measured, and the measurements that changed a plan.

**A note here is not a decision.** `docs/adr/` holds decisions, `docs/roadmaps/` holds what
a phase shipped, and `docs/reference/` holds what is true now. This folder holds the
working that justifies them — sweeps, spikes, profiles, surveys, and the arguments somebody
had to disown when the instrument turned out to be the flaw.

**Kept rather than discarded** for three reasons. A measurement nobody can find is a
measurement somebody repeats. A wrong prediction is worth more than a right one, because it
says which reasoning to distrust. And several of these are irreproducible without the work:
forty million production calls, a saturation testbed, and a competitor's engine read
line by line.

Two records here were named for what they concluded rather than what they measured.
`browser-git.md` and `real-git.md` are a supersession pair, and their DECISIONS are ADR-029
and ADR-030. What stays here is the evidence: the measurements, the reproduction, and the
cost figure `browser-git.md` corrects against itself by an order of magnitude.

**The first seven were the git-native arc**, scoped 2026-08-19 as parallel investigations of
the real code, one per slice. They stayed useful because the phases they describe were
mostly unwritten at the time, and an investigator's file and line citations are the fastest
way back to why a phase is shaped the way it is.

**A note here cites a document by the name it had when somebody wrote the note**, and
several of those names changed in the 2026-09-08 restructure. The citations are left alone
because most carry a line number, and a line number is only true against the file it was
read from. The names map like this:

| Cited as                | Now                                    |
| ----------------------- | -------------------------------------- |
| `GIT-NATIVE.md`         | `docs/evidence/git-native.md`          |
| `BROWSER-GIT.md`        | `docs/evidence/browser-git.md`         |
| `REAL-GIT.md`           | `docs/evidence/real-git.md`            |
| `DESIGN.md`             | `docs/evidence/design-doc.md`          |
| `MODEL.md`, `SCHEMA.md` | `docs/reference/`                      |
| `FORMAT.md`, `UI.md`    | `docs/reference/`                      |
| `MILESTONE-N.md`        | the Phase N record in `docs/roadmaps/` |

## The index

Newest first. **Came of it** says what the note changed, because a note that changed nothing
is still evidence and should say so plainly rather than read as a plan.

| Note                              | Dated      | What it measured                                                                             | What came of it                                                               |
| --------------------------------- | ---------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `scope-vocabulary.md`             | 2026-12-07 | The names in the solver: five read-only scouts, and a check of each claim                    | Phase 61, agreed 2026-12-07                                                   |
| `scope-model-trust.md`            | 2026-12-06 | The model beside one real trace, a simulation of 16 designs, and 11 million production calls | Phase 57.5, and four additions to Phase 56, agreed 2026-12-06                 |
| `scope-product-audit.md`          | 2026-09-11 | Nineteen components and nineteen rules against real products. The audit is parked at step 7  | `reference/JOURNEYS.md` and 86 observations. `testbeds/product-audit/`        |
| `scope-arrange-overlap.md`        | 2026-09-10 | How often arrange crowds a card outside it, and three repairs priced                         | The shift built the same day, `5870959`. `testbeds/arrange-overlap.ts`        |
| `scope-edge-model.md`             | 2026-09-10 | The rules over the router, audited against the stories; draw.io read                         | Phase 52 built it the same day, ADR-039. Nine more found, all fixed           |
| `scope-node-placement.md`         | 2026-09-07 | Three couplings in how a card is placed and picked                                           | Nothing built. Reproduced by `testbeds/node-stability.ts`                     |
| `scope-edge-placement.md`         | 2026-09-07 | The five decisions that place an edge, and what each costs                                   | Nothing built. Reproduced by `testbeds/route-stability.ts`                    |
| `scope-board-ux.md`               | 2026-09-07 | The board's placement work, decomposed into one seam and three builds                        | Phases 48 and 51, closed; §4b is open                                         |
| `scope-slot-control.md`           | 2026-09-06 | Whether manual slot control has a subject in the corpus                                      | Four repairs landed the same day; five decisions left                         |
| `scope-layered-layout.md`         | 2026-09-05 | Three patches against one unsatisfiable separation constraint                                | The layout half built the same day; the routing half not                      |
| `scope-solve-cache.md`            | 2026-09-03 | What the solve cache's capacity actually buys                                                | Nothing built. The dominant sequence needs a capacity of 1                    |
| `scope-solver-performance.md`     | 2026-09-03 | A profiling pass, and two optimisations measured as not worth keeping                        | The Newton search and the mixture-lobe start                                  |
| `scope-corpus-retune.md`          | 2026-09-03 | What a deferred number would cost, then the pass itself                                      | The retune landed; the rule is in `ROADMAP.md`                                |
| `scope-competitor-replication.md` | 2026-09-03 | Twelve competitor examples rebuilt on our own registry                                       | Ten reproduce. One defect found in `cache.on-write-path`                      |
| `scope-competitor-hands-on.md`    | 2026-09-02 | Both products opened and used, side by side                                                  | Three defects of ours, two retractions; `reference/positioning.md`            |
| `scope-archetype-candidates.md`   | 2026-09-02 | A competitor's 33 component kinds against our seven archetypes                               | Four fields recommended; `serverless` the only eighth-archetype candidate     |
| `scope-competitor-engine.md`      | 2026-09-02 | A competitor's engine on its own terms, no comparison                                        | Nothing built. Their determinism discipline is the part worth copying         |
| `scope-competitor-model.md`       | 2026-09-02 | A competitor's engine in `reference/MODEL.md`'s own shape                                    | Nothing built. The convergences are the strongest evidence either project has |
| `scope-literature-assessment.md`  | 2026-09-02 | The model put to outside research, twice                                                     | Nothing contradicted. One citation in three was invented                      |
| `scope-simulation-audit.md`       | 2026-09-01 | The whole simulator read against its own reasoning                                           | `reference/MODEL.md` §8; seventeen decisions, some still open                 |
| `scope-queueing-discipline.md`    | 2026-09-01 | A saturation testbed where ρ is exact by construction                                        | `reference/MODEL.md` §2 — Kingman on Erlang-C replaced M/M/1                  |
| `scope-alibaba-traces.md`         | 2026-09-01 | Forty million production calls                                                               | The `Cs²` floor, and a 5× headline struck by its own author                   |
| `scope-p50-reopened.md`           | 2026-08-31 | The p50's error surface across the shape range                                               | Four options proposed, none built                                             |
| `scope-sharding.md`               | 2026-08-31 | Why `cache.on-write-path` overclaimed, followed to `toCapacity`                              | Nothing built                                                                 |
| `scope-discover.md`               | 2026-08-31 | Whether the picture the strategy rests on is reachable                                       | Nothing built. Names an `openGraph` gap earlier in the funnel                 |
| `scope-solver-opportunities.md`   | 2026-08-30 | An audit's ten conclusions read back against the code                                        | Reordered twice. Found `RetryPolicy.budget` read by nothing                   |
| `scope-format-versions.md`        | 2026-08-30 | Whether the registry migration item names the right file                                     | `CliConfig` became a `z.strictObject` in `c520cec`                            |
| `scope-browser-storage.md`        | 2026-08-26 | Seven claims about code that now exists                                                      | Four were wrong; the file records why                                         |
| `scope-deploy.md`                 | 2026-08-19 | Arc slice 10 — the deploy junction                                                           | Nothing. Still under "Not scheduled" in `ROADMAP.md`                          |
| `scope-gitlab.md`                 | 2026-08-19 | Arc slice 9 — the GitLab adapter                                                             | Phase 43, sized L and built as S                                              |
| `scope-prs.md`                    | 2026-08-19 | Arc slice 8 — PRs in the product                                                             | Phase 40                                                                      |
| `scope-repo-editing.md`           | 2026-08-19 | Arc slice 7 — repo-backed editing                                                            | Phases 32–33, and ADR-035                                                     |
| `scope-repo-connect.md`           | 2026-08-19 | Arc slice 6 — repo connect and drafts                                                        | Phases 30–31. **Superseded in part** by Phase 30                              |
| `scope-demolition-2.md`           | 2026-08-19 | Arc slice 5 — Postgres out                                                                   | Phases 34–36                                                                  |
| `scope-demolition-1.md`           | 2026-08-19 | Arc slices 1–4, read for what could land independently                                       | Phases 20–23                                                                  |

Four records here are not scoping notes and are indexed separately, because each was
superseded by something that now holds its decisions.

| Record           | Dated      | What it is                                         | Its decisions                               |
| ---------------- | ---------- | -------------------------------------------------- | ------------------------------------------- |
| `real-git.md`    | 2026-08-27 | The spike proving the sha can be made true         | ADR-030. Built as 39.5                      |
| `browser-git.md` | 2026-08-26 | Git in the browser, re-examined and then falsified | ADR-029, superseded                         |
| `git-native.md`  | 2026-08-19 | The arc's discovery record                         | ADRs 005, 016, 017, 028, 031, 032, 034, 035 |
| `design-doc.md`  | 2026-07-30 | The original design document                       | ADRs 007, 012, 014, 016, 017, 033, 036      |

## The notes

What follows is why each was kept, in the order the notes arrived.

**`scope-browser-storage.md` — an audit of claims about code that exists.** Dated 2026-08-26, after
Phase 33 shipped, it audits claims made about code that now exists rather than proposing a
decomposition of code that does not. It is here for the same reason as the rest — the
citations — plus one of its own: four of its seven claims were wrong, and the file records
why, so the same research is not commissioned twice.

**`scope-format-versions.md` — an open item audited rather than a phase
proposed.** Dated 2026-08-30, it went looking for the registry migration strategy `CLAUDE.md`
had marked "now load-bearing" and found that the entry named files that never leave the
package, while the file that does leave — `kzkt.config.yaml` — has no version at all and is
already dropping keys silently. It is here because an open item that points at the wrong
subject costs the same research twice, and because the trigger it leaves behind (the day a
user can author a component or a rule) is the thing to watch instead of the calendar.

**`scope-solver-opportunities.md` — an audit's own conclusions read back
against the code.** Dated 2026-08-30, it scopes the ten opportunities a solver audit left and
reorders them twice — a queue-drain finding turns out to need no engine change at all
(`EdgePredicate` already carries `from`/`to`), and `queueingFactor` turns out to have a second
consumer in `design/fix.ts`, so two items land in two places rather than one. It also found what
the audit had walked past: `RetryPolicy.budget` is declared, persisted by the file format, named
by `retry-storm`'s own advice as _"the thing that actually bounds it"_ — and read by nothing.
Kept for the citations, and because an opportunity list ranked without reading the code is a
plan for work nobody has sized.

**`scope-discover.md` — a step whose scope was closed by completing its
examples rather than its subject.** Dated 2026-08-31. `docs/evidence/design-doc.md` named three
consequences of the Discover decision and all three are struck as done at Phases 44/45 — but
every one was about the picture being GOOD, and none about it being REACHABLE. It found that
`/` is the only public page, that it is a menu whose three cards each lead to a sign-in wall,
and that the picture the strategy calls the whole pitch lives in one place: a GIF in the
README, which you have to already be on the repository to see. It also found a second hole
nobody had named — `layout.tsx` declares no `openGraph` and there is no `opengraph-image`, so
a shared link previews as text, which is EARLIER in the funnel than the landing page is. Kept
for the two hazards it names in the code, for the asset measurements that decided the loading
strategy, and for the argument it makes against itself in §6.

**`scope-p50-reopened.md` — a closed item reopened by the trigger it left
behind, on the same day it was closed.** Dated 2026-08-31. `scope-solver-opportunities.md` §4
closed the p50 with a good derivation and an honest price, and ended with a condition rather
than a date — re-ask if a component ever ships with `σ` outside `[0.563, 0.988]`. Two things
were checked and one fired. `realtime.socket_server` declares `p50 == p99` and looked like the
sharper of the two; reading the code closed it instead — the bounded-queue plateau binds on that
component from the first request, so the approximation never runs there, and it is the only
component in the registry of which that is true. What fired is `serviceTimeP99Ms`, which shipped
that afternoon and handed `σ` to the user, with a trace importer that writes it from spans. Kept for the measured error
surface across the shape range — which says the algebraic bracket is soft at the bottom, hard at
the top, and that the p50's direction REVERSES past about ratio 8, so §4's "overstated, which is
the safe direction" stops being true exactly where a measured pair is most likely to land. It
argues against paying §4's price and proposes four smaller options instead, none of them built,
and it is explicit about the three things it does not know.

**`scope-sharding.md` — a question about one rule's wording, followed until it
reached the solver.** Dated 2026-08-31. It went looking for why `cache.on-write-path` overclaimed
and ended in `toCapacity`, one step at a time, each visible only once the one before it was
measured: a cache with nothing behind it, a component that did not exist, a default that binds at
four replicas, and a capacity formula that hands a hot partition a fraction of a machine instead
of the machine it lives on. Kept for three things — the measurement that killed the obvious repair
(raising the shard default breaks `feed.read-path`, which is the only shipped design that sets
`keySkew`), the exact blast radius of the formula correction (one node in the entire corpus, and it
is the one the affected scenario is about), and a rule that was proposed and withdrawn because it
would have blamed a design for a limitation of ours. Nothing in it has been built.

**`scope-alibaba-traces.md` — an open question answered by going and getting
the data.** Dated 2026-09-01. `scope-p50-reopened.md` named the fact that would decide it — what
shape real measured service times actually have — and assumed the answer was out of reach at 2 TB.
The release is chunked at three minutes, one chunk is 200 MB, and three of them are 40 million
production calls. Kept for three findings and one method. The p50 note's premise inverts: flat
tails are a minority and the dominant population is WIDER than the band, with only about a
quarter of real services inside it. Phase 11's eighth-archetype trigger is checked against a real
fleet and does not fire — five call kinds, all mapping onto the existing seven, at 99.3%
coverage. And fan-out, which nobody asked about, is ×1 on 62% of production caller-callee
relationships against 86% in our corpus.

§5 is the longest and the most instructive, because it walks a finding up and then most of the
way back down. `queueingFactor` joined against observed load looks flat where `1/(1−ρ)` predicts
4.4×; a second test built to close the "CPU is not ρ" objection, on 9.5 million instance-minutes
with no CPU in it, is flat too — and settles nothing, because it normalises by each instance's
own peak and a peak is not a capacity. What the same data does establish is that **90% of
production instance-minutes sit under 25% CPU**, so the striking divergence lives in a tail of
about a thousand observations and the 5× headline is struck. The discipline question is left
unresolved and, more usefully, shown to be unresolvable from a production trace: settling it
needs a system driven to saturation on purpose. Kept as much for the method — a pre-registered
interpretation that had to be disowned when the instrument turned out to be the flaw — as for the
numbers. §6 ranks what is left, §7 is what the data cannot reach, §8 is what would make any of it
wrong.

**`scope-queueing-discipline.md` — the question its predecessor declared
unanswerable, answered by building the instrument instead of finding one.** Dated 2026-09-01.
`scope-alibaba-traces.md` §5 established that no production trace can settle whether
`queueingFactor` is too pessimistic, because both of its load proxies failed the same way — CPU
is not ρ, and an instance's busiest minute is not its capacity. A testbed has no such problem:
`testbeds/saturation.mjs` is a real bounded-concurrency server where ρ is exact by construction.
At ρ=0.9 one slot measures 38× and sixteen slots 1.93×, against a model that says 10× for both,
and the single-server rows match the model closely — which is what says the rig measures queueing
rather than something else. Kept for the finding that follows: the parallelism is not a missing
field, it is `rpsPerReplica × serviceTimeMs.p50`, and every component in the registry implies one
between 15 and 200. §3 states the assumption that would shrink it before anyone acts, §4 is what
the change would do to the BOARD rather than to the numbers, and §5 recommended a reading exercise costing
nothing to decide whether any of it was real, and §6 is that exercise done — which changed the
answer. Nine components are genuinely parallel and the overstatement holds; two are compute-bound
and unverified; and **two reverse**, because Redis executes on one thread, so `1/(1−ρ)` is right
for the part of its service time that queues. The repair is not a global constant, and that is
the file's most useful sentence.

**`scope-simulation-audit.md` — the whole simulator read against its own
reasoning, once, after its largest change.** Dated 2026-09-01, the day `bee2fab` stopped
congestion assuming one server. Four passes over four slices — the queueing closed form and the
drain it composes with, the node, the edge, and propagation — each asking whether every choice
is stated, whether the stated reason is sound, whether every limitation is on the record, and
whether the code does what its comment says. Its durable product is `docs/reference/MODEL.md`, which is
canonical for what the solver models; this file is the evidence. Kept for the measurement that
found `walk.ts` explaining a right number with the mechanism from the wrong regime, for the
per-component table showing every scenario stepping at the shed threshold, for two findings in
the unsafe direction that no test had caught (a breaker halving a p99 that should fall by a
sixth; a write charge that reaches the status and nothing else), and for the seventeen
decisions it leaves waiting rather than takes — each priced, each with a recommendation. One is
landed: a node that read `shedding` while serving every request, found by opening the board after
1,926 tests had passed over it, and pinned at exactly its own threshold by any upstream of the
same size.

**`scope-archetype-candidates.md` — a competitor's component registry read
against our archetypes, to decide what is worth taking.** Dated 2026-09-02. Invariant 9 makes this a
narrow question — not "is this component interesting" but which of four things it needs: nothing, a
field, an eighth archetype, or a new output dimension. Two thirds of their 33 kinds are numbers on
an archetype we already have. Kept for the four fields it recommends and the one archetype it
argues for. **Per-segment service time is the best value in the list**, because our own solver
already concedes the gap in writing — `design-index.ts:184`, that an autoscaler "cannot see that a
write costs more than a read" — and `bySegment` is a primitive four edge fields already use.
**`serverless` is the only candidate for an eighth archetype**, on the bar invariant 9 sets: its
service time is bimodal and the mix depends on arrival rate, so no fixed number can state it. The
note also records what was declined and why, of which **staleness is the one worth wanting** —
replication lag and index lag are real design questions, and they need a new output dimension rather
than an archetype, because our model measures rate, latency, error and cost and has nowhere to put
an answer about visibility.

**`scope-competitor-engine.md` — a competitor's engine audited on its own
terms, with no comparison in it at all.** Dated 2026-09-02. `scope-competitor-model.md` reads their
engine against ours choice by choice, which is the right shape for deciding what to argue about and
the wrong shape for answering "how do they model things" — a reader after the second question has to
subtract us from every paragraph. This one answers it directly, in `docs/reference/MODEL.md`'s sections, and
it closes the gaps that document's §9 admitted: the five `behaviour-*.ts` modules, the heap, and
every test file. Kept for three things. **The archetype system**, which is the largest part of their
engine and the easiest to underestimate — 33 node kinds, each carrying a mechanism no other kind has,
against a stated bar that a component whose only identity is its default sliders is a re-skinned
service. **The determinism discipline**, which constrains almost every archetype and is held
consistently enough to be worth copying as a practice: unconditional RNG draws so replay never
depends on a slider, controllers that draw no randomness at all, and "has enough time passed"
always asked of absolute simulated timestamps. And **the gap between the model and its
presentation**: nearly every limitation is documented honestly at the line that causes it, and none
of them reaches a reader who has not opened the source — including a p99 taken from at most 512
strided samples, sitting under a README promising nothing is approximated.

**`scope-competitor-hands-on.md` — both products opened and used, side by
side.** Dated 2026-09-02, and it exists because `CLAUDE.md` says to — _"where the only witness to a
value is the running product, budget for looking at it."_ The same three-tier system built in each,
then every surface exercised. Kept for what only using it could find. **Three defects of ours**: a
fix preview that clears its finding and leaves the system 100% failing, a camera with no recovery —
scroll pans rather than zooms, there is no fit control, and the board can be scrolled empty with no
way back but a reload — and `collab.live-room`, which could not be FAILED at any load, since a lone
entry node reports its whole workload served at 0ms and every SLO metric asks how the served traffic
fared. **Two retractions**, and both came from checking a claim against this repository's own
record. `checkout.fan-out` showing four of its eight nodes was a restored attempt, not a framing bug,
and the store was one query away the whole time. And "scenarios pass on arrival" is not a defect at
all: `docs/roadmaps/04.5-the-submission-gate.md` tabulates what each starter _holds to_ and gives the reason — a first
draft that failed its own p99 at 1× "makes 'it has held for a year' a lie". The method failures are
worth more than the findings were. And **what the comparison actually
settled**: their vocabulary and content win, ours wins interrogation and reproducible grading, and
neither half of theirs needs a discrete-event simulator. §15 is the reset that came out of it.

**`scope-competitor-model.md` — a competitor's engine audited in our own
document's shape.** Dated 2026-09-02. `another project` is MIT, ten days old, 943 stars, and
does what this project does with a discrete-event simulator instead of a closed form — so its
engine is read here the way `docs/reference/MODEL.md` reads ours, choice by choice, to find out what the
other answer to the same question looks like. Kept for three things. The convergences, which are
the strongest evidence either project has that a choice is right: the slowest child sets the wait,
a retry is real load on its target, arrivals are Poisson, and a breaker needs a minimum sample
count before it may trip — that last one arrived at three ways, by our argument in a rebuttal, by
their code, and by four production libraries in the literature pass. The divergences that are
**not** about discrete-event versus closed form and are therefore the ones worth arguing about:
capacity as a slot count rather than a rate, a mean rather than a median service time, declared
rather than derived variability, and loss at a full queue rather than at a declared threshold —
theirs is physics where ours is a claim. And the two things their engine has that ours
structurally cannot: abandoned work still holding a slot, which is what makes a retry storm
compound, and a per-request key that lets a whole chain agree which record it touched.

**`scope-literature-assessment.md` — the model put to the outside, and the
answer read back against the code.** Dated 2026-09-02. A dossier built from `docs/reference/MODEL.md`, the
audit and the queueing note — the maths with its formulas, the declared limitations, the known
defects and the in-house measurements — went to a research agent with fifteen ranked questions,
and the report is kept beside this file. Its headline is that nothing in the dossier's
measurements was contradicted, and its most useful sentence is the last caveat rather than any
recommendation: no published source gives an error envelope for this combination, so
`tests/queueing-closed-form.test.ts` is not scaffolding awaiting better sources, it is the only
instrument. Kept for three things. The structural finding — ten of fifteen questions restate
items already in the audit's sign-off queue, so a long report is a second opinion on a work
programme rather than a new one. The blast radii measured rather than estimated, and the
observation that `design/fix.ts` sits on every row, so a change to how a quantile is read lands
in two places or the resolver hunts for a number that clears nothing. And §3, eight places the
report is pushed back on — three of them corrections rather than questions, including a
circuit-breaker CTMC that cannot produce a fraction from a deterministic failure rate, which is
the original clockless objection reappearing one level down.

**Round two is why it is kept rather than filed.** The eight challenges went back, and the
verification pass withdrew a citation (Reed 2009 proves process-level limits, not a steady-state
wait), relabelled a second, and confirmed the third — one invention in three, in a bibliography
that read well. It also **reversed the headline recommendation**: the atom-plus-exponential reader
round one named is disqualified for log-normal service rather than merely caveated, no published
study covers our σ range, and the correct subexponential asymptotic carries a warning that it is
inaccurate at exactly the quantiles we read. And it turned the breaker item into something else
again — four production libraries (Hystrix, Resilience4j, Envoy, Polly) all carry both an
evaluation window and a minimum-volume guard, for the reason the challenge argued, while nothing
published derives the open fraction that way. A report worth arguing with twice.

**`scope-competitor-replication.md` — a competitor's example gallery rebuilt
on our own registry, lesson by lesson.** Dated 2026-09-03. The three earlier another project notes read
their code, read their engine and used both products; none ran their CONTENT through our solver.
All twelve of their examples are built here and asked one question each — does the lesson
reproduce, and at what multiple. Ten do. **The one that does not is their flagship**: on a plain
three-tier read path our `storage.sql` never passes 71% at any load, because `compute.app_server`
at 3,000 rps per replica saturates first and sheds everything above — and it is weaker than four
of our six stores, so **every database lesson in their gallery needs the app tier over-provisioned
before it can be told at all.** Theirs is calibrated so the store is always the weak point; ours so
the compute tier is, which is a real consequence of describing a Postgres rather than a teaching
prop. **Where we win is the hot key**: replicas 2 through 8 of an eight-shard store serve an
identical 13,091 rps, exactly as the inspector's own help text promises, with a `Skew ×6.6` row and
`datastore.hot-partition` naming it — a plateau that is exact rather than simulated. Also records
the two that are out of reach and why (autoscaling's transient, replica staleness), the retry-storm
timeout that reaches 100% errors, and one defect: **`cache.on-write-path` fires on a write segment
declared at share 0**, nagging about a configuration with no consequence.

**Extended the same day with their five reconstructions and a cross-engine comparison.** The
reconstructions are their strongest content — a real system each, a cited source, and a specific
failure at a specific multiple, which is what makes them checkable. **Twitter/X lands its multiple
exactly**: at 2× the fanout group saturates and the headline p99 and error rate do not move at
all, so reads stay green while timelines go stale and the only thing that says otherwise is
`async.silent-loss` — the rule `scope-competitor-hands-on.md` said we shipped with no design
demonstrating it. Netflix reproduces all four of its sub-claims and WhatsApp all three, with a
0.0% error rate at every rung beside a delivery backlog in the thousands. Spotify gives the
amplitude and not the rhythm (six milliseconds between the two steady states; "every 20s" needs a
clock we do not have), and Stripe's gateway sheds at 8× rather than 4× because on our numbers the
unsharded ledger gives way first. **§7 is the engines compared rather than the content**: their own
database preset, 6 servers at a 30ms mean with `serviceCv 0.7`, run as a virtual-clock M/G/c with
gamma service against our closed form on the identical queue — agreement within 2% to ρ = 0.7, and
every error above it an overstatement, because our variability floor computes with `Cs² = 1` where
their preset declares 0.49. Also records what the first pass got wrong: four of the five
reconstructions were sized broken at 1×, which tests the sizing rather than the claim.

**`scope-corpus-retune.md` — what a deferred number would have cost, measured
before deferring it — and then the pass itself, later the same day.** Dated 2026-09-03. The second
half records what landed in what order and what each step moved: the drain's other half as the
write's duration and not the copies, `storage.sql`'s write time, and the mix — plus the two defects
the first declared number exposed, a segment that never reached a node owning its card, and a fix
resolver that had drifted from the walk. Grades net: none moved. `Capacity.writeServiceTimeMs` is built and no component
declares one, because every model change that moves a number forces a scenario re-measure and
`checkout.fan-out`'s cliff has already moved twice that way. Kept for three measurements the retune
should not have to repeat. **A 2x write on `storage.sql` moves that cliff from 4x–6x to 2x–3x.**
**Adding replicas cannot fix it** — 2 to 5 replicas moves the ledger from 40% to 39%, because
`writeCostMultiplier` is `replicas / shardCount` and a replica adds capacity and write charge in
equal measure, which is that component's own headline caveat working as designed and a repair
proposed here before it was measured. And **the workload was probably always the wrong number**: at
a 35% write share the scenario has exactly the shape it was authored with, quiet at 4x and apart at
6x, with nothing else changed — and a checkout where two thirds of requests are order writes is not
a mix anybody has. The rule it proposes is in `ROADMAP.md`: land mechanisms when ready, land
corpus-moving numbers in one pass.

**`scope-solve-cache.md` — a file's own stated open question, answered by
running the instrument it shipped with.** Dated 2026-09-03. `simulation/cache.ts` says `stats()` is
there "for deciding whether the capacity is wrong" and nothing outside its test has ever called it.
Kept for three findings, only one of which is a hit rate. **The docblock describes a consumer that
was deleted at Phase 38.5** — an eight-point timeline, where the one caller today solves two designs
per selected commit. **The dominant sequence needs a capacity of one**: walking down a log is 49% at
every capacity including 1, because a commit's parent is the next commit's own design, so the value
everybody would attribute to the cache is structural rather than stored. And **the only sequence able
to reach the 64-entry bound is a traffic drag**, whose entries are answers at traffic factors nobody
returns to — so the capacity's measured effect is not hit rate but how many dead answers are held,
which is 1MB on a corpus design and 39MB on an imported one, because the bound is on count while an
entry's cost scales with the design. Also records what only the running app could say: the cache is
discarded on a tab switch and on a panel collapse, so nothing reached by clicking ever approaches
the bound.

**`scope-solver-performance.md` — a profiling pass, including the two
optimisations that were tried and measured as not worth keeping.** Dated 2026-09-03, prompted by
asking whether the engine would be faster in another language. Kept for four things. **There is no
hotspot** — self-time spreads evenly across `node.ts` and `walk.ts`, the expensive setup runs
exactly once per node, and the fixed point's eleven rounds are right for the depth. **A `WeakMap`
memo on the hottest function made it slower**, because the rates objects are fresh each round and
there was nothing to hit; the prediction was wrong and measuring cost ten minutes to find out.
**The frame budget had been quoted at twice its real size** all through the investigation, from
reading `solution-provider`'s "two full graph walks per frame" as a description rather than as the
argument for the context that prevents them — which moves the wall from ~120 nodes to ~300. And the
number that settles the language question: **a flat `Float64Array` layout is 12.4x faster in the
same language**, where Python measured 3.4x SLOWER on solver-shaped code and 10.7x on numeric.

**`scope-layered-layout.md` — three patches read back against the
problem they were patching, which turned out to be one unsatisfiable constraint.** Dated
2026-09-05. Lane assignment, graded obstacle costs and a wider `ROW_SPACING` were all
shipped or drafted against defects found by building a design by hand — and all three are
approximations to a separation constraint that `auto-layout.ts` states nowhere and cannot
satisfy as written: `ROW_SPACING` is 168 and a node's DRAWN height is 175, so the rows
overlap by seven units before an edge exists. Kept for three things. **The measurement
contradicted the proposal twice** — the knee is 192 and not the 240 that had been
recommended, and teaching the router about the badge band changed no route at all, with
byte-identical output. **The card cut is a missing layout phase, not a routing bug**:
`app → object` cuts `sql` by exactly one card width at every spacing, because the edge spans
three layers with no dummy vertices to reserve it a row, which is the properness precondition
Brandes–Köpf assumes and this code never established. And **the formulation has a name, a
linear-time algorithm and a paper on this exact diagram class** — Rüegg et al. (GD 2015)
extends Brandes–Köpf for nodes of differing size WITH ports, motivated by data-flow diagrams,
and the 2020 erratum names two flaws to avoid, one of them undocumented before it. §7 records
a claim made and withdrawn: interval-graph colouring is exact for the channel only until
somebody drags a node, after which the general problem is back and `Lanes` is a first-fit
approximation of what the literature calls nudging. **Its layout half was then built the same
day** — properness, per-pair separation and Brandes-Köpf with both erratum fixes — and the
build moved `layeredLayout` OUT of the package, because its only callers were app-side and a
position is sized from what a card draws. Its routing half is deliberately not built.

**`scope-slot-control.md` — a deferred feature scoped before it is
built, and found to be mostly already there.** Dated 2026-09-06. The previous session deferred
manual slot control on `EdgeRoute` — `{ side }` to `{ side, slot? }` — on the grounds that it
"needs a gesture that doesn't collide with the repoint drag." It does not: while an end is in
the air the board draws one dot per slot, `pickAt` resolves the drop to one of them, and the
release reads the dot's side and discards its index. Kept for three things. **The
measurement of whether it has a subject** — seven of the forty-nine sides in the corpus carry
two or more edges, none carries both directions, and two put two far ends on one row, ordered by
the alphabetical order of two UUIDs. **A defect found on the way, measured rather than asserted**: the re-point
release resolves the dropped side against the four side midpoints while the dots it drops
onto are the per-slot ones, so on the sides that already carry an edge a drop exactly on a
drawn dot pins that side at 5 of 109 dots, and whether it pins at all depends on the zoom.
`bdfea9b` fixed the same thing for the line and renamed the call in the release without
moving it. And **the merge rule** — pinned indices honoured and clamped, free edges filling
the rest in far-end order, byte-identical to today with no pins — plus the smaller repair that
should land regardless of the slot: the crossing at the fan, two far ends on one row
ordered by which line turns first rather than by the spelling of their ids. Both
repairs landed the same day, and so did the two the note calls inherited rather than its own:
a move that unset a whole route now drops only the bend, and a new edge honours the dot it was
let go on the way a re-pointed end already did. It leaves five decisions, each with a recommendation, and it is explicit that the corpus is the
wrong instrument for the first of them.

**`scope-board-ux.md` — two audits turned into a sequence somebody can build.** Dated
2026-09-07. `scope-edge-placement.md` and `scope-node-placement.md` each rank findings and
neither says in what order to fix them; four documents say what the board should do and none
says that either. This is the decomposition, and its shape is the finding: most items are two
modules disagreeing about what a node OCCUPIES, so one seam fixed where everything reads it
turns four entangled jobs into three that can be sequenced by appetite. Kept for three things.
**The reader table** — six callers of a node's extent, and the two that get it wrong, of which
`labelledBounds` pads the wrong side by the wrong number, is read only by the initial camera
fit, is tested by nothing, and was found independently twice. **The one way the item breaks
routing**, stated before anyone tries it: the router's two coverage tiers look like the same
disagreement and are not, and collapsing them discards a measured regression. And **what
review did to it** — two items deleted as no-ops, two re-sized upward because the repair
they named does not work, one mechanism claim simply wrong, and six new decisions surfaced.
The phase shapes survived and the contents did not, which is the argument for reading a plan
against the code before building it rather than after. It became the Phase 48–51 sequence, of
which 48 and 51 are closed. **§4b is a defect the plan created rather than found**: fixing
every edge's sides by default removed 16 side flips and left nobody ageing a stale side out,
which after a dozen card moves holds half of every end to a side the cards have moved away
from. `testbeds/stale-sides.ts` measures it.

**`scope-edge-placement.md` — a felt symptom taken apart into the
mechanisms that could produce it.** Dated 2026-09-07, after a session of hand-building
boards produced "i feel like our edges behave unpredictably". It reads the five decisions
that place an edge — side, slot, stub, corridor, path — and measures what each costs the
parts of the board an edit was not about. Kept for three findings and one gap. **The
default is the worst corner available**: `connect` pins the source side of every edge
dragged out, and that configuration keeps every side flip an automatic board has while
paying the card-cutting of a fully pinned one, where pinning both ends removes the flips
for nothing. **A hand-placed bend disappears when an unrelated edge joins the same side**,
because the stub grows with the edge's index and `keptWaypoints` trims to the stub — the
waypoints stay in the document, so nothing records that the drawing changed. And **drawing
one new edge redraws one to two existing ones**, at every board size, because slots
re-space about their side's centre. The gap is the fixtures: not one shipped starter
declares a `routes` entry, so every test and screenshot in the repository is of a board
with no pins, while every board a person draws has one on nearly every edge.
`testbeds/route-stability.ts` reproduces all of it. Nothing in it has been built.

**`scope-node-placement.md` — the same question asked of the other
half of the board.** Dated 2026-09-07, the node counterpart to `scope-edge-placement.md`. It
opens with what is RIGHT, because that changes how the rest reads — one snapping funnel, so
an unquantised coordinate is not expressible by a gesture, and one placement list that the
painter and the picker both walk, so they cannot disagree about where a card is or which of
two is in front. What is left is three couplings and a gap. **A multi-selection silently
changes shape when it moves**, because each card's destination is snapped independently, so
two cards at different phases converge — half a card width at the coarsest step, from a
gesture that said "move these together". **An arrange snaps its own output after routing for
the unsnapped one**, which is 11 units of displacement at the default step and 63 at the
coarsest, where it turns a layout with no card crossing into one with 168 units of it. And
**a card's click region is 55 units taller than the card**, which the app's own grow gesture
places cards close enough to share — a 31-unit band belonging to both, resolved by draw
order rather than by which card the pointer is nearer. The gap is the same one the edge
audit found: nothing in the corpus overlaps, nothing is off the grid, and both defects
measure as harmless there. `testbeds/node-stability.ts` reproduces all of it.
