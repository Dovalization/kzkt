# Phase 54 — the numbers say what they mean

**Status:** closed 2026-09-15.

**Goal:** a finding is about the traffic that the design carries, and a summary states the
figure that the model computed. Where the model samples or rounds, the words say so.

> "A rule that fires on a configuration with no consequence is a defect." ADR-033 writes
> the sentence about rules. A summary that claims one rung more than the model found is the
> same kind of defect.

## Why now

The product audit put trust first (`docs/evidence/scope-product-audit.md`, "Triage, on
2026-09-14"). Phase 53 kept work from loss. This phase is for the findings and the figures
that are wrong, or that say more than the model does.

Four observations are about rules that read the wrong thing. `cache.on-write-path` fires on
an edge that no write reaches (A34). A timeout on a request type that never reaches an edge
silences `retry.without-timeout` (A42). `network.cross-zone-sync-call` fires inside one trust
zone (A11), and it stays after the user prices the hop (A19).

Two observations are about warnings that do not exist. A queue with no consumer reads
healthy (A12). An autoscaler at its ceiling that still saturates, and outbound shares above
100%, get no rule (A20).

Nine observations are about summaries. "Holds to 6×" names the rung where the design gives
way (A26), because the list of limits samples nine rungs (A73). The header shows one p99, and
no p50 (A28). A queue shows the latency of its consumer as its own (A40), because a new edge
out of a queue starts synchronous (A69). Four more show a correct number in a way that
misleads: A17, A23, A25 and A79.

## What the investigation found, before the first change

**A34 and A42 reproduce on the audit's files.** On option R (`fan-out-on-read`), the edge
from the Timeline API to Recent posts carries 1.47 million reads a second and no write.
`cache.on-write-path` fires on it. On `checkout-sync`, only checkout requests reach the edge
from Payments to the provider. A timeout on order status alone keeps `retry.without-timeout`
silent. When that timeout goes too, the rule fires.

**The cause is one reading in `predicates.ts`.** `carriesKind` and `declares` read an edge
with no `carries` as an edge that carries each request type in the workload. `fanout` and
`timeoutHeadroomMs` read each declared type in the same way.

**The solve cannot supply the reach as it is.** At 0× each rate is zero.
`rule-corpus.test.ts` pins that `cache.on-write-path` still fires at 0×, because a position
of the slider is not a fact about the design. The solver already has a reach with no rate
in it. `edgeReach` in `solver/edge.ts` multiplies `share` by the misses of a cache, and it
is zero when `carries` excludes the type. A walk from the source of each type, over the
edges with a reach above zero, tells which types reach an edge at any traffic.

**A69 has a result that the audit did not see.** On an async edge from a queue to a saturated
worker, `async.silent-loss` fires. Its message says that the work goes with no signal, but a
broker keeps that work as backlog. `queue.consumer-cannot-keep-up` already names the same
worker. The probe used one worker at 400%:

| Edge out of the queue | Queue p99 | Rules that fire                                                                                  |
| --------------------- | --------- | ------------------------------------------------------------------------------------------------ |
| sync                  | 747.0 ms  | `queue.consumer-cannot-keep-up`, `sync.no-timeout-into-saturated`, `scale.fixed-fleet-saturated` |
| async                 | 15.0 ms   | `queue.consumer-cannot-keep-up`, `async.silent-loss`, `scale.fixed-fleet-saturated`              |

So the async edge corrects the latency of the queue (A40). It also needs `async.silent-loss`
to stay off an edge out of a queue or a stream.

**A11: the matcher reads direct membership only.** The Phase 6 gate chose that "until a rule
actually needs to ask that question". `network.cross-zone-sync-call` asks it now. A group
holds a nested group in `children`, or the nested group names it in `parent`. `setGroup`
accepts both.

**A19: `networkMs` is one number on the edge, not one for each request type.** A test of its
presence is enough to say that the hop has a price.

**A12 needs no new predicate, and A20 needs two.** A queue or a stream with traffic and no
outgoing edge matches `hasDownstream: false`. An autoscaler at its ceiling needs the settled
replica count against `maxReplicas`. The shares need a sum. An undeclared share is 1, and two
children at 1 are the normal case, because each request calls both. So the sum counts the
declared shares only.

**No scenario grade reads a finding.** `slo.ts` grades the figures. `findings-gate.ts` only
holds the findings back until a submit. So a new rule moves no grade.

**The gate has no way to say "new, report only".** `kzkt check` blocks on a finding at or
above `failOn`, and `ignore` names rule ids. The package is 0.1.0 in `cli/main.ts`, and it
has no record of its changes.

**A26 and A73: the ladder has nine rungs, and the slider has 65 positions.**
`TRAFFIC_LADDER` is 1, 1.5, 2, 3, 4, 6, 8, 12 and 16. "Holds to" prints the first rung where a
node gives way. The slider moves in steps of 0.25. A search between two rungs adds solves.
The ladder runs in the solve worker, and at 250 nodes one solve costs 11 to 25 ms
(`docs/evidence/scope-solver-performance.md`).

**A28: the figures for each type exist, and no output carries them.** `system.p50` and
`system.p99` are each a maximum over the entry nodes and over the types. The walk holds the
pair of each type at each node (`latencyByNodeSegment`), and `systemMetrics` keeps only the
maximum.

**A17 and A25 have one cause in common.** `formatRps` rounds each rate below 1,000 to a whole
number. So the WHY panel of Cold Storage reads "rpsPerReplica 0 rps" for 0.36, and the header
reads "0" for the 0.05 of Restore. Cold Storage also has no `rpsPerReplica`, so its ceiling
comes from its slots. The card then hides the p99, and the datastore list has no `held` row
in its place.

**A25 also puts the label in the wrong place.** The header writes "fixed" after the figure of
its own type. So the label reads as the prefix of the next type.

**A23 and A79 are one line each.** `workload-panel.tsx` rounds a share with
`Math.round(share × 100)`. The first row of the inspector is the state word beside
`formatUtilisation`. `node-state.ts` holds the limits: saturated from 100%, and shedding
above the component's own `shedAbove`.

## Decisions taken on the way in

The triage agreed the first three. The investigation gave the others.

1. **The new rules report first and fail later.** For one release they report findings and
   do not fail a build. After that they count under the team's `failOn`.
2. **"What breaks first?" gives its multiplier to the step of the slider, 0.25×.** A row can
   then move the slider exactly there, when phase 59 gives a row that control (A78).
3. **A new edge out of a queue or a stream starts asynchronous.** An edge that a design
   already holds keeps its mode.
4. **A request type reaches an edge when some of its requests take that edge, at any
   traffic.** The walk follows `edgeReach` from the source of each type. The slider does not
   change the answer, so a rule says the same thing at 0× and at 1×. Each clause about types
   reads only the types that reach the edge: `carries`, `carriesKind`, `hasRetry`,
   `hasTimeout`, `fanout` and `timeoutHeadroomMs`. One type must meet all of them.
5. **A nested group counts as membership.** A node in a subnet group inside a trust zone is
   in the trust zone. The change reverses the Phase 6 gate for the reason that the gate
   gave: a rule now asks the question.
6. **`async.silent-loss` does not match an edge out of a queue or a stream.** The buffer
   keeps what its consumer cannot take, and `queue.consumer-cannot-keep-up` names that case.
7. **A rule says which release added it.** `introducedIn` on a rule names a kzkt version.
   `kzkt check` does not block on a rule that is new in its own version, and the report says
   so. The next version blocks on that rule with no edit. This phase makes kzkt 0.2.0, and
   `packages/kzkt/CHANGELOG.md` records what changed.
8. **The three new rules are warnings, and the shares rule reads declared shares only.** A
   warning blocks only a team that sets `failOn: warn`. None of the three is certain to be a
   defect: a log with no reader and shares for independent calls are both real designs.
9. **The header names the request type of its figures.** The header gives the p50 and the
   p99 of the type with the slowest p99, which is the type of today's headline. The traffic panel gives
   the pair for each type. With one type, the header names none. The solve publishes the pair
   of each type beside the headline, and no number moves.

## The steps

| Step | Subject                                                                                  | Status |
| ---- | ---------------------------------------------------------------------------------------- | ------ |
| 0    | The record, and the roadmap row                                                          | done   |
| 1    | Probes R and G become tests, with each gap marked as a failure that the suite expects    | done   |
| 2    | A34, A42: a rule reads only the request types that reach an edge                         | done   |
| 3    | A11, A19: a nested group counts, and a priced hop clears the cross-zone warning          | done   |
| 4    | A12, A20: three new rules, which report first, and kzkt 0.2.0                            | done   |
| 5    | A40, A69: a new edge out of a queue or a stream starts asynchronous                      | done   |
| 6    | A26, A73: the exact multiplier, to the step of the slider                                | done   |
| 7    | A28: the p50 and the p99 of each request type                                            | done   |
| 8    | A17, A23, A25, A79: small figures at their true precision, and each state with its limit | done   |
| 9    | The browser check, and the D3.1 and D3.3 journeys                                        | done   |

## Done when

- Each of the 15 observations has a test that fails before its step and passes after.
- Probes R and G are tests, and the suite expects none of them to fail.
- `cache.on-write-path` is silent on option R. `retry.without-timeout` fires on
  `checkout-sync` when only order status has a timeout.
- The D3.1 journey (A26) and the D3.3 journey (A28) stop being `test.fail`.
- `kzkt check` and the board agree on the corpus (`tests/cli/check.test.ts`).
- kzkt is 0.2.0, and its record of changes names each rule that fires differently.

## What the build found

- **Probes R and G are tests in `tests/simulation/rule-probes.test.ts`.** All 19 R probes fire, and all
  19 stay silent in their near miss. The five G cases of this phase fail today. Each one is
  `it.fails` with its observation, so the suite tells when a repair lands.
- **The G cases name the three new rules before the rules exist:** `queue.no-consumer`,
  `scale.autoscaler-at-ceiling` and `traffic.shares-over-100`.
- **Three G cases are not tests.** The review gave no rule to a lone load balancer or to
  retries on writes. A test that nothing fires on them would go stale. The managed products
  at one replica are A10, and phase 56 holds them.
- **A rule reads a walk, and no rate enters it.** `rules/reach.ts` walks from the source of
  each request type over the edges whose `edgeReach` is above zero. The rule context builds
  the walk once for each evaluation. So `cache.on-write-path` still fires at 0× on a design
  that writes through a cache.
- **One type must meet all the clauses about types.** The audit named two cases, and a third
  sits between them. Reads that retry with a timeout, beside writes with neither, read over
  the whole edge as "a retry and no timeout". A predicate test now holds that case silent.
- **Six predicate tests drew an edge that no traffic reaches.** Their designs had an edge from
  `api` to `db` and no edge from the client. They passed because each declared type counted.
  Each one now has the edge from the client.
- **Only the finding of A34 moved in the corpus.** The comparison ran the four starters, the
  four audit designs and option W, at 0×, 1× and 4×. One finding changed:
  `cache.on-write-path` on option R, which is gone at all three.
- **Option R is a testbed now.** `home-feed-fan-out-on-read.design.yaml` is the head of the
  `fan-out-on-read` branch in the private audit repository, as the audit sized it.
- **A node is in the nearest tagged group that holds it.** The walk reads `children` and
  `parent`, and a visited set stops a cycle. The nearest group wins, so a trust zone inside a
  trust zone is still a boundary.
- **`hasNetworkTime` is a new edge clause.** It asks whether `networkMs` is present. A hop
  priced at 0 ms counts, because the user said that the hop is free.
- **The filler loses one subject, from A19.** Its edge from the API gateway to Web crosses
  from the Edge zone into the Internal network, and it declares `networkMs: 1`. The three
  edges from the client state no price, and they still fire. The filler has no nested group,
  so A11 moves nothing in the corpus.
- **The three new rules fire on probe G, and on nothing in the corpus.** The four starters,
  the four audit designs and option W give the same findings before and after, at 0×, 1× and
  4×.
- **The queue rule reads the walk, not a status.** At 0× a queue with no consumer is `idle`,
  and it still has no consumer. The walk behind the clauses about types already knows which
  nodes a type reaches, so `receivesTraffic` reads that walk.
- **A rule names the version that added it.** `introducedIn` on each new rule is 0.2.0.
  `kzkt check` reports their findings with "new in kzkt 0.2.0, reported and not blocking", and
  does not count them against `failOn`. The next version counts them with no edit.
- **The shares rule needs a margin, so its limit is 1.0001 and not 1 exactly.** A split of
  70%, 10% and 20% comes to a little more than 1 in floating point. The inspector shows it as
  100%, so it must not fire.
- **kzkt is 0.2.0, and `packages/kzkt/CHANGELOG.md` is new.** It lists the rules that fire on
  less, the two that fire on more, and the three that report first. One type with no timeout
  now fires `sync.no-timeout-into-saturated`, which makes it one of the two.
- **One function decides the mode of a new edge.** `newEdgeMode` in `connect-edge.ts` makes an
  edge out of a queue or a stream async, and otherwise takes the `inboundEdgeMode` of the
  target. A connection, a placement and a splice all call it.
- **A splice test held the old rule.** A queue spliced into a sync call kept its far hop sync,
  so the queue waited on the store behind it. The test now expects both hops async. A
  realtime server takes the place of the queue as the case where the two hops differ.
- **`async.silent-loss` stays off an edge out of a buffer, and the corpus does not move.** No
  edge out of a queue or a stream in the corpus is async into a consumer that falls behind.
  In the rule corpus, `queueChain(3)` now fires `queue.consumer-cannot-keep-up` alone.
- **An edge that a design already holds keeps its mode.** So `checkout-queued` in the audit
  still waits on its worker, and its queue still shows the latency of the worker (A40). To
  correct it, the user sets that edge to asynchronous in the inspector.
- **The search solves the steps between two rungs, and only where a node gives way.**
  `breakingPointsAlongLadder` solves the nine rungs, then each step of 0.25 between a rung
  where a node first gives way and the rung below it. `breakingPoints` reads all the solves
  together, so each node gets the first step where it stopped coping.
- **The rungs overclaimed on more than the audit's designs.** On the bench tree of 25 nodes,
  the rungs said 3× and the search finds 2.25×. On twenty workers at 500 rps each, the rungs
  said 6× and the search finds 5×.
- **The extra solves cost 20% to 45%.** The search added 3 to 5 solves on the bench trees,
  and the ladder runs in the solve worker. The median of five runs:

  | Nodes | Rungs only | Rungs and steps |
  | ----- | ---------- | --------------- |
  | 25    | 11 ms      | 13 ms           |
  | 100   | 35 ms      | 48 ms           |
  | 250   | 92 ms      | 134 ms          |

- **The summary names both numbers:** "Holds to 4.75×, gives way at 5×". The first number is
  one step below the first break, and the search solved it. When the first break is the first
  step, the summary says "Gives way at 0.25×".
- **The step belongs to the package now.** `TRAFFIC_STEP` in `traffic-sweep.ts` is also the
  step of the slider in `traffic-control.tsx`, so the two cannot disagree.
- **A node that gives way and recovers between two rungs is still invisible.** An upstream
  that starts to shed can do that. The search reads only the intervals where the rungs saw a
  first break.
- **The D3.1 journey holds.** It reads both numbers from the summary. The first is below the
  second, and the second is the first tick on the slider.
- **The solve publishes the pair of each type.** `system.bySegment` holds the p50 and the p99
  of each request type, at the entry nodes where the type enters. The headline pair takes each
  maximum on its own, so it can put the p99 of one type beside the p50 of another. No number
  moves.
- **The header shows the pair of the slowest type, and names it.** The name comes from the
  workload in the app, because a solve carries ids and no language (invariant 10). With one
  type, the header names none.
- **The traffic panel lists the pair of each type**, under "What breaks first?", when there
  are two types or more.
- **Two SLO fixtures needed the new field.** `slo.test.ts` builds `system` by hand in two
  places. The field is required, because each `SolveResult` comes from `solve()`.
  `MODEL.md` §5 lists the field in its table of the headline.
- **The D3.3 journey holds.** It finds a p50 and a p99 in the header, and the name of the
  type, on `checkout-sync`.
- **One formatter was behind two of the four.** `formatRps` rounded each rate below 1,000 to
  a whole number, so 0.36 and 0.05 printed 0. A rate below 1 now keeps two significant
  figures. The WHY panel of Cold Storage and the fixed rate in the header both read it.
- **A store keeps its p99 beside `held`.** The service case hides the p99 where `held`
  speaks, because there the figure is the lifetime of a connection. The p99 of a store is a
  wait that its caller pays, so Cold Storage now shows both.
- **A share shows one decimal**, through `sharePercent`. So 0.5% and 3.5% read as themselves.
- **"fixed" sits before its own figure**, and the title of the entry names its request type.
  The browser check verifies the order, because no unit test renders the entries of the
  header.
- **The state row says "65% busy", with the limits of the component under it.** `formatBusy`
  and `stateLimits` in `inspector/status.ts` hold the words. The rows of "What breaks first?"
  use `formatBusy` too, and a shed names its own limit there: "starts shedding above 95%".
- **The browser check ran as a spec against the dev server**, on `checkout-sync` and the
  filler. It printed what the board showed, and kept screenshots:

  | Observation | What the board showed                                                                       |
  | ----------- | ------------------------------------------------------------------------------------------- |
  | A28         | "Checkout p50 330ms p99 1.3s" in the header, and the pair of each type in the traffic panel |
  | A26, A73    | "Holds to 2.25×, gives way at 2.5×", where the old rungs were 2 and 3                       |
  | A79         | "starts shedding above 90% · 95% busy" in the list, and "5% busy" with its limits           |
  | A25         | "fixed 0.05" in the header of the filler, before its own figure                             |
  | A23         | 0.5 and 3.5 in the share fields of Presence and Upload                                      |
  | A17         | "Offered 0.05 rps" and "P99 5.0min" in the inspector of Cold archive                        |

- **The header of the filler names Presence, at 15 minutes.** The filler puts a held
  connection on a synchronous edge, so that `realtime.held-connection-sync` fires. The
  headline p99 was 15 minutes before, with no name, and now the header says which type it is.
- **The Issues panel covered the card of Cold archive in the screenshot.**
  `node-figures.test.ts` holds the rows of that card: `held`, and the p99.
- **One story counted the dashes in the header.** "Nothing wired up yet" expected one dash
  for latency. The header has a p50 now, so the story expects two.
- **All 21 journeys pass.** The only failures are the ones that the suite expects: A41, A51,
  A53, A57 and A70.
- **Done when, checked.** Each criterion holds, except one part of the first. A25 has two
  halves. The rounding has a test. The position of the "fixed" label has only the browser
  check, because no unit test renders the entries of the header. The other 14 observations
  each have a test that failed before their step.
- **The copy pass kept the words on the board and changed the rule titles.** The summary, the
  header, the state row, the rows of "What breaks first?" and the "fixed" label stay as built. The three new rules take
  shorter titles, in the words of an engineer on call. They are "No consumer behind this
  queue", "Autoscaler maxed out, still saturated" and "Traffic shares over 100%". The
  report-first mechanism and the three warnings stay as decided.
