# The solver vocabulary: five scout reports, as they came back

_Dated 2026-12-07. The raw material of `docs/evidence/scope-vocabulary.md`._

A scout is a language model that reads one set of files and changes nothing. These five ran on
Claude Sonnet. Each report holds names, lines and quotes, and no report recommends a name.

**Nothing checked most of these claims.** `scope-vocabulary.md` holds the claims that a check
confirmed, and the three that a check corrected. A line number here is a line of the working tree
of 2026-12-07. That tree held step 2 of Phase 56, and no commit held that step.

---

## Scout: ceiling.ts

Scope: all 1195 lines of ceiling.ts read. Sibling checks only in node.ts, design-index.ts, edge.ts, walk.ts. All line numbers are `ceiling.ts` unless marked.

## 1. Synonym groups

**A. The function "pool excess at a rate" has four names. Sure.**

- `PoolSearch.excess` (839), built by `excessFor` (607).
- `at` (880, 913, 948, 974), `trial` (1136), `excess` (the first argument of `narrowed(excess, ...)`, 772).
- Its result is `Point` (853, "A rate a node's pool was tried at, its excess there").
- 455 and 445 call one evaluation a "check" ("its own check at that ask"), and 62 says "certain check". 455 says one walk replaces "one trial each". So check = trial, likely.

**B. Pool capacity in rps is `threads ÷ hold` under many names. Sure.**

- `threads / (holdMs / 1000)` appears at 207, 492, 619 and 975.
- Names: `capacityRps` (492), `poolRps` (975), "the pool's rate" (975, 1124), the first term of `poolExcess` (618), "`s = threads ÷ hold(s)`" (518).
- The thread count is `threads` (615), `poolThreads` (618), `callee.threads` (1004).

**C. The trial rate is an rps number with many names. Sure.**

- `rps`: `Point.rps` (854), `CeilingSearchRoot.rps` (83), the parameter `rps` (883).
- `servedRps` (607, 839).
- `tryRps` (1159), `nextRps` (920), `askRps` (798).
- "the rate asked" (58, 755, 876).
- `nodeRates` is the same trial as a map, `scaledBy(offeredRates, servedRps / offeredTotal)` (629).

**D. The previous round's search result changes name at each hop. Sure.**

- `search.root` (845), then `ceilingSearchRoots` (824, 95).
- Then `startAt` (106, 532), then `start` (884), then `atStart` (887).
- Also `isOnStep` (84), then `wasOnStep` (917), then `start.isOnStep` (890).
- Prose calls it "the root of the round before" (751, 875).
- `previous` (105, 512) is a different previous-round carrier: the cycle seeds.

**E. The attempt factor is "attempts" and "multiplier". Likely.**

- `edgeAttemptMultiplier` (286) wraps imported `attemptMultiplier`. The locals are `multiplierOf` (405), `multipliers` (543) and `multiplier` (549).
- Prose says "attempts its target's failures cause" (253) and "the attempts a round found" (382).
- `edgeBase` (267) wraps imported `edgeContribution`. `firstAttemptLoads` (374) says "every call is made once".
- The source rate changes name: `servedFromSource` (edge.ts:288), then `sourceRate` (255, 267), then `rate` (352, 589, 1037).

**F. Latency is renamed twice. Sure.**

- `latencyByNodeSegment`, then `target99` (287), then `p99Ms` (293).
- `latencyP50ByNodeSegment`, then `target50` (288), then `p50Ms`.

**G. The same node-eligibility test appears under four names. Likely.**

- It is "has a thread pool, not in a wait cycle, offered above 0".
- Names: `pooled` (115, no cycling check), `hasPoolToCheck` (556), `candidates` and `isCandidate` (467, 480), and the early `return undefined` in `excessFor` (611).
- `isPooled` (239) is a Set of `pooled`.

**H. The node a trial reads has many names. Likely.**

- `callee` (1001, 641), `calleeId` (1033), "what it waits on" (44, 316), `waitedOn` (630, 1012), "node waited on" (75).
- "what it calls" (31, 335), `edge.to.node` (243), "target" (252, 287).
- The caller side: `edge.from` and "source" (252, 273), `callerId` (320), "callers" (66).
- The ordering names `callersFirst` and `calleesFirst` (344, 241) use "caller" and "callee" for whole-graph order.

**I. Rate-only served rates have many names. Likely.**

- `rateServed` (108, 359), `rateRates` (596, 794), `rateServedTotal` (360), `rateServedHere` (1044), `rateState.served`, `rateFacts`.
- `letThrough` (595) is also `servedAt(...)`, which is "held by its rate alone" (design-index.ts:371).
- But "lets through" at 92 and 518 means the pool limit.

**J. The ceiling and its pieces. Likely.**

- `ceilings` (92, "the rate each one lets through"), `ceiling` (361, 799), `search.ceiling` (846), `ceilingBelow` (757).
- `root` is the rate where the search closed. `search.ceiling = isOnStep ? below.rps * (1 - STEP_MARGIN) : below.rps` (783). So root and ceiling are one rate, apart from the margin.
- `UpperBounds` (447), "upper bounds" (230) and `upperAsks` (401) are not the ceiling. They are the highest ask.

**K. What a hold-jump is called. Unsure on whether switch and step are one idea.**

- `Switch` (865), `switchesInside` (1107), `isNearSwitch` (621), `SWITCH_OFFSET` (76).
- Prose also says "changes state" (75, 1103), "change" (1127, 1134) and "threshold" (851, 862).
- 1124 and 1129 treat step as the effect of a switch: "A step that no switch explains stalls the secant".
- But `isEveryNodeClearOfSteps` (219) tests only the queue-fills switch.

**L. Asked or offered load. Likely.**

- `offered` (101), `sent` (415), "what its callers send" (396).
- `ask` (424) and `UpperBounds.asks` (448, "each node's total ask") are the upper offered or served load.
- `asks` (411, 555), `certainAsk` (709) and `ask` (491) are the same map renamed.

## 2. Overloaded words

- **rate**
  - A node's capacity limit (26, 188, 1058, `const rate = capacityAt(...).effectiveRps` at 223).
  - Any rps scalar (176, `[segmentId, rate]`).
  - A map: `rateRates` (596) and `rates: SegmentRates` (506).
  - A prefix meaning "by the rate alone" (`rateState` 109, `rateFacts` 120).
  - The pool's rate (975).
- **ask**
  - The rate a ceiling is asked at (798).
  - A callee's served total in a trial (1053).
  - The upper-bound total per node (424).
  - A verb for a query: "no trial has asked" (721, 997).
- **load**
  - A per-node map (167, 334).
  - One edge's carried load (252).
  - `Switch.load` (866): a charged load (1061), a served total (1065) or an offered total (1068).
  - `chargedLoad` (224).
  - "load that fills its queue" (214).
  - `SAME_LOAD` (79, "the share of a load").
- **step**
  - A jump in the hold (44, 1124, `isOnStep`).
  - An iteration of `narrowed` (1136, `MAX_CEILING_STEPS` 41, `STALLED_STEPS` 73, `Bracket.stalled` 1098).
- **margin / tolerance**
  - `STEP_MARGIN` is the back-off below a step (783), the probe offset (654), the on-step threshold (781, 1142), and the near-step windows (226 uses 4x, 622 uses 2x).
  - `CEILING_TOLERANCE` is the search-stop width (40, 1144) and also a gap on the excess (892, 936, 1138, 1168).
  - `CERTAINTY_MARGIN` (64) and `VERIFY_MARGIN` (69) are both shares of the pool's rate left spare.
- **clear**
  - The set of nodes whose waited-on nodes all have room (241, 482).
  - Away from a step (219).
  - `clearTo`, a rate with no ceiling below it (841).
  - To certify a node: "clear a node" (230).
- **excess**
  - `PoolSearch.excess` is a function (839) and `Point.excess` is a number (855).
  - `certified`'s excess includes the margin and uses the ask (498). The `Point.excess` it is stored into does not (713).
- **entry**: `entries` is outside arrivals (101). `entry` is a `DesignIndexEntry` (199).
- **node**: a node id (`nodeId`), `entry.node` (a `NodeInstance` object, 203, 1066), `edge.to.node` (an id string, 243). `entry.component` (279) is also in play.
- **state**: round state (`RateState` 509, `ceilingState` 154, `trialState` 1020). It also means a node changing state (75, 851). `RateState` has no rate in its own meaning.
- **walk**
  - The round's own walk (189).
  - The trial walk (520).
  - A walk at the upper bounds (230).
  - "walked as one" (78).
  - `sweptLoads` (338) is a lighter pass.
- **own**: the node's own check (445), "the round's own walk" (189), "a thread pool of its own" (305), `own` and `ownRates` (413, 433).
- **wait**: time in the hold (31). Dependence in `waitedOn`, `waitEligibleEdges` and `waitsOnClear` (242).
- **callee**: a direct callee (`calleesFirst`) or a transitive one. `waitedOnInOrder` is "at any depth" (316), and `OpenCallee` (1001) draws from it.
- **answer**: a ceiling result (1046) or a boolean (743).
- **search**: the whole process (40, 755), the per-node record `PoolSearch` (838), and `searchOf` (705). `searching` (542) is a re-entry guard.
- **reach**: `reach` (410) and `reached` (570) are unrelated maps.

## 3. Mixed families

- **Direction words.**
  - `bracketBelow` (879) is the entry, for "ceiling below rps".
  - `bracketAbove` (912) is "above a rate that keeps up".
  - `bracketUnder` (947) is "below a rate that falls short".
  - Under/below read as the same direction here. I could not confirm that.
  - `ceilingBelow` and `knownCeilingBelow` (722, 757).
  - `calleesKeepUpAbove` (651, "STEP_MARGIN more... above its ask").
  - `belowStep` (1145), `beside` (954), `besideSwitch` (1152).
  - `MAX_TRIALS_ABOVE` (58).
  - "over" at 26 means division.
  - "ceilings above it" (579) means callers in the graph, not higher rates.
  - "serves under its rate and under its ceiling" (336) means limited by.
- **High/low/upper/lower.**
  - `Bracket.low` and `high` (1091). `lowEnd` (974). `isKnownHigher` (965). `weightLow` and `weightHigh`.
  - `UpperBounds` and `upperAsks`. `highest` and `raised` (427).
  - "lower of" (26, 576).
  - `Point` ends are low and high, while the bounds are "upper". Lower bounds do not exist as a word.
- **Previous/last/before/next.**
  - "last round's hold" (31), "the round before" (751, 875), `previous` (105), `startAt` (106).
  - `next` is a field (97), a local (125) and a Point (931). `nextRps`, `nextLoads`, `nextScaleAt`.
  - Not clearly one idea: `previous` holds seeds, `startAt` holds roots.
- **Offered/sent/asked/reached.**
  - Offered = sent for a callee (335, 415).
  - `reached` (570) is about the pass, not load.
  - `ask` is a different idea (see sections 1 and 2).
- **Served/answered/let through.** 92, 518, 574 and 595 (see I). `answer` at 1046 is not served.
- **Keeps up / room / clear / certain / sure.**
  - `keepsUp` (842, `excess >= 0`), `withRoom` (191, `excess >= 0` with a 5% margin), `certified` and `certain` (463, 560), `canCertify`, `VERIFY_MARGIN`.
  - "for certain" (455), "to spare" (66), "faster than" (188).
  - All mean excess >= 0, with a different margin and source: the 5% margin (64), the 2% one (69), the trial's own walk (191), the bounds walk (463).
  - "sure" does not appear.
- **Try/trial/probe/ask.**
  - `trial` (520, 1136), `tries` (75, 755, 876), `trials` counter (918, 974), `trialState`, `at`, `check`.
  - "probe" does not appear.
  - "ask" (above) is mostly the query, and "try" is mostly the rate test.

## 4. Glossary seed (25)

1. round (31): one pass of the fixed point (`serveRound` 100).
2. offered (101): the load a node is sent.
3. served (89): what a node passes on after rate, and ceiling if any.
4. ceiling (92): the rate the pool lets through where it binds.
5. rate (26): the node's capacity limit.
6. pool (305): thread pool, `concurrency × replicas`.
7. hold (26): mean thread-hold time per request, including its waits.
8. threads (615): pool size.
9. excess (855): pool rps minus served rps.
10. keeps up (58): pool excess >= 0 at a rate.
11. falls short (843): pool excess < 0.
12. trial (520): a walk with a node serving a given rate.
13. walk (189): one pass that computes holds and facts.
14. bracket (879): an interval holding the ceiling.
15. root (82): where a search closed.
16. step (44): jump in a caller's hold from a callee's state change.
17. switch (865): a node's load against its threshold.
18. margin (53): a relative fraction back-off or share.
19. tolerance (40): relative width at which a search stops.
20. certified (463): known to keep up from a walk at the upper bounds.
21. callees first (241): ordering by waited-on edges.
22. callers first (344): the reverse ordering, undefined with a cycle.
23. facts (93): the walk's latency and failure results.
24. pending / open callee (1001): a node a trial left without a ceiling.
25. segment (1): a kind of request, in `SegmentRates`.

## 5. Could not classify

- **Switch versus step.** I would need to know whether a step always has a switch behind it (1124 says "where"). If it does, "step" is the effect and "switch" is the cause.
- **Check versus trial.** 455 and 445 use "check" (also `hasPoolToCheck`) for something a trial approximates. I would need to know whether certify's check is the same quantity.
- **VERIFY_MARGIN versus CERTAINTY_MARGIN.** Both are shares of a pool's rate to spare. I do not know whether the 2% and the 5% are meant to be one concept.
- **`entry.node` versus `entry.component`.** 304 says "A component". I did not trace which is the design object.
- **"Sheds" at 1104 versus "queue fills" (214, 1127).** Likely one idea, but not stated.
- **`SAME_RATE` (56) versus `SAME_LOAD` (79).** Both are share-based equality tests. 56 is a float guard and 79 is a loose round test.
- **A comment error at 50.** "Ten times the relative tolerance of the stop rule" does not match `STEP_MARGIN = 1e-3` against `CEILING_TOLERANCE = 1e-7` (40) or `STEP_TOLERANCE = 1e-5` (71). It looks stale, which suggests a rename or retune.

---

## Scout: walk.ts, node.ts, by-segment.ts

All 889 + 979 + 166 lines were read. Paths are in `packages/kzkt/src/simulation/solver/`. W = walk.ts, N = node.ts, B = by-segment.ts, DI = design-index.ts. I checked siblings only for names used in these files.

## 1. Synonym groups

1. **p99 downstream wait: three names (sure).**
   - `Downstream.downstreamMs` (W:366), `LatencySplit.downstreamMs` (output.ts:145) and `CycleSeed.downstreamP99Ms` (W:132).
   - One value is renamed as it moves: W:872 `downstreamP99Ms: result.breakdown.downstreamMs`, read back at W:637 `const downstreamMs = seed?.downstreamP99Ms`.
   - The p50 twin always carries the quantile: `downstreamP50Ms` (W:104, 367, 133).
2. **Own p99 latency of a walk result (sure).**
   - `WalkResult.latencyMs` (W:71), `RoundFacts.latencyByNodeSegment` (W:735) and the lognormal pair's `p99Ms` (W:418, `p99Ms: result.latencyMs`).
   - Its twin is `latencyP50Ms` (W:96), `latencyP50ByNodeSegment` (W:744) and `p50Ms`. The unqualified name means p99; the doc at W:743 says "the same walk on the registry's stated p50".
   - `breakdown` (W:82) is also p99-only, and no name says so.
3. **Quantile, track, level (likely).**
   - `TRACKS` (W:15, lognormal.ts:128) is `{p50: 0.5, p99: 0.99}`.
   - `waitOn = (q)` (W:457) is called with `TRACKS.p99`.
   - W:436 says "each track keeps a child only when its reach clears that bar", and W:372 says "the slowest of them per quantile".
   - lognormal.ts:122 says "two levels"; W:99 says "both tracks'".
4. **Median and tail (sure).** "median"/"tail" (N:321) are p50/p99. `serviceTimeMs: {p50, p99}` (N:62) has no `Ms` on its fields. `serviceTimeP50Ms` is the `SolverField` (N:299). `serviceP50`/`serviceP99` are locals (W:625-626).
5. **Service time (sure).** `serviceTimeMs` (N:62), `serviceTimeOf` (W:472), local `serviceTime` (W:624), param `serviceMs` (N:742, W:499), `LatencySplit.serviceMs` (W:642), "own work" (W:481). Its field is `serviceTimeMs` but its pair carries no unit.
6. **Callee (likely).** `children`/`WalkedChild` (W:357, 396), `calleesFirst` (W:826), `target` (W:451), `edge.to.node`, "the nodes it waits on" (W:576), "downstream services" (W:43). The opposite side is "CALLER" (W:48) or "parents" (W:32).
7. **Threads, slots, concurrency (likely).**
   - `concurrency` (N:69) is "slots" (N:178: "a ceiling in slots").
   - `NodeRoundTerms.threads` is `concurrency × replicasRunning` (W:350).
   - Docs say "thread pool" (W:156, 190).
8. **Fleet size (likely).** `replicas` (N:444), `replicasRunning` (W:292), `scaledReplicas` (N:502), "machines" (N:477), "box" (N:413), "copy"/`copiesPerShard` (N:461). `running` (W:216) is a `Capacity` object, not a count. Shard and partition are used as synonyms in N:399-441.
9. **Write charge (sure).**
   - `copiesPerShard` (N:461) is a count. `writeCostMultiplier` (N:567) returns the same number for datastores only.
   - It is passed as `copiesPerShard` at DI:335, but arrives as `multiplier` in `chargedForUtilisation` (N:643).
   - `writeChargeMultiplier` (N:634) is that times `writeServiceRatio` (N:614). Its doc at N:622 and the doc at N:534 both say "what a write costs in read-equivalents".
10. **Served rates sit in a param named offered (sure).**
    - `queuedServiceRatio({offeredRps})` (N:665) and `chargedForUtilisation(offeredRps, …)` (N:642).
    - `queuedServiceRatioAt` fills it with `totalRate(rates)` (DI:332), and W:297 passes `ratesAt(served, …)`.
    - `queuedRatio` (W:294) is the same value, shortened.
11. **Admitted traffic (likely).** `served` (W:141), "accepted" (W:318), "let in" (W:321), "survivors" (W:205), "admitted" (N:723). The unadmitted side is `shedRate` (W:341). "arrivals" (W:173) is the offered side.
12. **Node failure (likely).** `nodeFailureRate` (W:191, 342) is `ErrorBreakdown.nodeRate` (output.ts:158), and it combines `baseErrorRate` (N:86) with `shedRate`. `inheritedFailureRate` (W:709, 134) is `inheritedRate` (W:638, 647). The seed copy renames it (W:874).
13. **Mean hold (sure).** `meanHoldMs` (W:489), `meanHoldIn`/`Of`/`sIn` (W:558-577), `holdMs` (ceiling.ts:200) and the `meanHoldMs` param (N:762) share a name with the walk function.
14. **Failure and error (sure).** Fields say `failure*` (W:105, 735). Their type is `ErrorBreakdown`. The solver input is `errorRate`/`baseErrorRate` (N:244, 297). `NodeState.errorRate` is an output (N:255).
15. **Cycle seed (likely).** `CycleSeed` (W:131), `previous` (W:154), `cycleSeeds` (W:767), local `seed` (W:636). All are "last round's answer".
16. **Congestion and queueing factor (likely).**
    - `congestion` (W:183), `nodeCongestion` (N:810), `knownCongestion` (N:833), `congestionByUtilisation` (DI:50).
    - `parallelQueueingFactor` (N:967) and local `inflation` (N:815).
    - "queueing factor" (output.ts:142).
    - W:230 says "inflate by the same congestion factor".
    - The doc at N:796 gives congestion = 1 + share × (inflation − 1), so inflation is the undamped step and congestion the damped one.

## 2. Overloaded words

- **latency**
  - `nodeLatencyMs` is the node's own, with no downstream (N:741).
  - `WalkResult.latencyMs` is own plus downstream (W:664).
  - `NodeState.latencyMs` is the worst segment (W:57-59).
  - N:56 says "latency budget" for service time.
- **ceiling**
  - A per-replica rate limit: `ceilingFromConcurrency` (N:107), "no throughput ceiling" (N:49).
  - The thread-pool-bound rate in `round.ceilings` (W:159).
  - `oneShardCeiling` (N:465).
  - The queue's rate limit: "At the ceiling" (W:266).
  - The latency clamp: "only ceiling" (W:273) and "same ceiling" (N:962).
- **capacity**
  - `Capacity` holds rates only (N:381).
  - `ResolvedCapacity` also holds `hitRate`, `baseErrorRate` and service times (N:46).
  - `component.capacity` is the registry block (N:167).
  - `capacityAt` returns a `Capacity` (DI:365).
  - N:13 says capacity means "what one node can absorb".
- **full**: `isQueueFull` means the queue is at its rate (W:338). `isFull` also covers the thread pool at its ceiling (W:186, 348).
- **slots**: concurrency slots (N:178) against `queueSlots` (W:293) for queue places.
- **server**
  - `parallelServers` and `servers` are parallel channels inside one machine (N:81, 973).
  - "15 servers" (W:244) is the same sense.
  - "app server" (W:238) is a component.
- **service**: the work (`serviceTimeMs`) against a component ("a service states no hit rate", N:37; "downstream services", W:43).
- **hold**
  - `rateFromConcurrency` calls service p50 `holdMs` (N:195).
  - `meanHoldMs` is service time plus downstream wait (W:481).
- **wait**
  - Own-queue delay: `waitRatio` (N:976), Kingman "mean wait" (W:231).
  - Pool wait: `poolWaitMs` (N:762).
  - Wait on callees: `waitMs` (W:449), `waitOn` (W:457), `waitEligibleEdges` (W:396).
- **queueing**: `breakdown.queueingMs` is `nodeP99 − serviceP99` (W:642). That includes the drain and `poolWait` (N:749), not only queue delay.
- **downstream**
  - The time term (`downstreamMs`, W:366).
  - The result bundle (`Downstream`, W:364).
  - The memo map `round.downstream` (W:165).
  - The verb `walkDownstream` (W:378).
- **reach**
  - The fraction of requests that make a call (`WalkedChild.reach`, W:359).
  - "reachable rate" for `effectiveRps` (W:278).
  - `reached` is the set of nodes a change touches (W:825).
- **rate**
  - Requests per second: `SegmentRates` (B:125), `total.rps` (B:129).
  - Probabilities: `failureRate`, `hitRate`, `breakerRejectedRate`.
  - `SegmentRates` is "request rates" (B:123) yet holds latency in `latencyP50BySegment` (node-state.ts:393).
- **utilisation**: charged served over `effectiveRps` (W:228). `targetUtilisation` is sized on offered, uncharged load (N:510).
- **BySegment**: the design-time wrapper type (B:23) and its inner key `bySegment` (B:23), against a suffix on live maps (`latencyP50BySegment`, node-state.ts:393).
- **ratio**: `writeServiceRatio` (N:614), p99/p50 `ratio` (N:361), `waitRatio` (N:976), `queuedRatio` (W:294), `inFlightAtCapacity` (N:783).
- **errorRate**: input base rate against output combined rate (N:254-259).
- **resolve**: `resolveCapacity` (N:121), `resolveServiceTime` (N:353), `resolveRoundFacts` (W:783), field `resolved`.
- **walk**: whole-graph pass (`RoundWalk`, W:138), single-node recursion (`walkNode`, W:599), and a sub-walk from one node in `meanHoldMs` (W:496).

## 3. Mixed families

- **offered/arriving/load/demand**
  - `offered` (W:140).
  - `offeredRps` (N:506).
  - "arrivals" (W:173).
  - "load" (W:25, `chargedLoad` in DI).
  - "demand" is absent.
  - "arrival rate" (N:178) is capacity, not load.
  - Same idea, except `chargedOffered` (W:225) is read-equivalents.
- **served/answered/throughput/let through**
  - `served` (W:141).
  - "lets through" is the ceiling (W:156).
  - "throughput" is capacity (N:49, 384).
  - "answers" (W:216) is the scaler.
  - Served and let-in are one idea. Throughput means the limit, not the realised rate.
- **rate/rps/capacity/ceiling/limit**
  - `rpsPerReplica` (N:53).
  - `nominalRps` (N:385).
  - `effectiveRps` (N:383).
  - `workRps` (W:188).
  - "the node's rate" (W:157) is `rpsPerReplica`-bound.
  - "limit" (N:738) is a pool or queue.
  - These are not one thing: per replica, fleet, reachable and working rates are different quantities.
- **hold/wait/service time/latency/downstream**: see sections 1 and 2. Hold includes downstream, service time does not.
- **congestion/inflation/factor**: one chain, see group 16.
- **round/pass/iteration/walk**
  - `RoundState` is the load going in (W:538). `RoundWalk` is the state plus memos (W:138). `RoundFacts` is the answers (W:734).
  - "pass" (W:28).
  - `iterations` (graph.ts:507).
  - "walk": see section 2.
  - Round and pass are likely one thing.
- **known/cached/memo/resolved**
  - `memo` (W:161), `cached` (W:196, 387, 522, 840), `known` (N:834), `resolved` (N:73), and `nodeTerms`/`poolWaits`/`downstream` maps.
  - These are per-round or per-solve caches under three names.
  - `resolved` is not a cache. It means "defaults decided".
  - `known` at graph.ts:87 looks like a different meaning (unsure).
- **terms/facts/state**
  - `NodeRoundTerms` (W:181), `terms` param (W:492), "downstream terms" (W:143), `RoundFacts` (W:734), `RoundState` (W:538), `NodeState`.
  - Terms are derived inputs, facts are outputs and state is inputs, except `NodeState`, which is an output. This one is not clean.

## 4. Glossary seed (25)

1. **segment**: a traffic class with its own rates (B:1-3).
2. **BySegment**: a design field, either plain or per-segment (B:23).
3. **SegmentRates**: a segment-keyed number map (B:125).
4. **node**: one placed component instance (N:5).
5. **entry**: node + component + resolved + capacity (DI:38).
6. **component**: a registry definition (N:123).
7. **replica**: one machine in a fleet (N:477).
8. **fleet**: all replicas of a node (N:15).
9. **offered**: load arriving at a node (W:140).
10. **served**: load a node admits (W:141).
11. **shed**: refused early (W:341).
12. **charged load**: rate in read-equivalents (DI:306).
13. **nominalRps**: the whole fleet's rate (N:385).
14. **effectiveRps**: reachable rate after skew (N:383).
15. **utilisation**: charged served over `effectiveRps` (W:228).
16. **congestion**: the multiplier on service time (N:790).
17. **service time**: a node's own work, as a p50/p99 pair (N:62).
18. **drain**: time to empty a bounded queue (W:304).
19. **pool wait**: thread wait beyond mean hold (N:753).
20. **mean hold**: average time a request keeps a thread (W:481).
21. **ceiling**: the rate at which a thread pool binds (W:156).
22. **downstream**: wait on synchronous callees (W:372).
23. **reach**: the fraction of requests making an edge call (W:400).
24. **round**: one walk of every node and segment at a fixed load (W:23).
25. **cycle seed**: last round's downstream terms (W:121).

## 5. Could not classify

- **`cycleNodeIds` (W:758) against `waitCycleNodeIds` (DI:85).** The first is a per-round, dynamic set. The second is static. Does the walk's set also include nodes upstream of a cycle? I would need to read the `enteredCycle` propagation and the graph.ts use.
- **`isFull` + `nodePoolWait`.** Is "full by ceiling" always a binding thread pool? The ceiling can also come from `ceilings` set by something other than the pool. I would need ceiling.ts's search logic.
- **`entry` against solve.ts `entryIds` (solve.ts:286).** I would need to know whether the second means entry-point nodes.
- **`utilisation` on `NodeState` (output.ts:183).** Is it offered-based or served-based? I would need node-state.ts's computation.
- **Orphaned docs.** Three doc blocks sit above the wrong declarations. The `chargedForUtilisation` doc is at N:573-596, above the `writeServiceRatio` doc, and the `serviceTimeVariability` doc is at N:851-882, above `hasMeasuredServiceTime`. The `parallelQueueingFactor` doc is at N:933-964, above the `POISSON_ARRIVAL_VARIABILITY` constant. These make some names look attached to the wrong concept.

---

## Scout: graph.ts, solve.ts, design-index.ts, edge.ts, node-state.ts

All paths are under packages/kzkt/src/simulation/solver/. I read all five files whole. I grepped siblings only to confirm definitions. I wrote nothing to disk. Line numbers are from the working tree.

## 1. Synonym groups (one concept, several names)

1. **One iteration step.** (sure)
   - Code: `advanceRound` graph.ts:67, `serveRound` graph.ts:85, `RoundFacts`, `calmRounds` :243, `iteration` :558, `MAX_ITERATIONS` :122.
   - Also: "One fixed-point step, `F(offered)`" :35, "damped step" :131, "propagation round" edge.ts:274.
   - User-facing text says only "pass": "Load keeps growing on every pass" solve.ts:471, "pass limit" :477 and :518, "per pass" :462.
   - Evidence of one thing: `growthPerRound` is quoted as "per pass" solve.ts:462. "the load is doubling every round and the cap is 64" solve.ts:426 sits beside "the last pass".
2. **The convergence test.** (sure)
   - graph.ts:616 `const hasSettledLoad = hasConverged(…)`: two names for one test, one line apart.
   - `latencyHasSettled` :175 is "the same relative epsilon `hasConverged` uses" :172.
   - `RELATIVE_CONVERGENCE_EPSILON` :139 is also called "ε" :135 and "relative-epsilon threshold" :400.
   - Rule id says converge: `solve.did-not-converge` solve.ts:467. Title says settle: "Load never settles" :469.
3. **Outcome of a non-settling run.** (sure)
   - Same fact: `outcome` (graph.ts:508, solve.ts:160), type `SolveStatus` (graph.ts:13), `classifyStalledOutcome` (:402), "stalled" (:387).
   - `growing` is shown as ruleId `solve.did-not-converge`, title "Load never settles" (solve.ts:467-469).
   - `oscillating` is shown as `solve.oscillates` and "swinging between passes" (:500, :504). `unfinished` is shown as `solve.still-settling`, "closing in" (:514, :518).
   - Other words for the same fact: "ran out" graph.ts:236, "stopped" :500.
4. **Cycle and loop.** (sure)
   - Code says cycle: `cycleNodeIds` graph.ts:535, `unsettledCycleNodeIds` :521, ruleId `solve.sync-cycle-latency-unbounded` solve.ts:534.
   - Same finding says loop: title "Synchronous loop with no timeout" :536, "nothing in this loop has a capacity limit" :473.
5. **The change in one round: delta, residual, movement.** (likely)
   - Names: `undampedDelta` graph.ts:602, "the residual `F(x) − x`" :131, "round-over-round delta" :261, `movedThisRound` :491, "movement between passes" solve.ts:520.
   - `previousDelta` (:222) and `previous` (:272) name one value inside this file.
6. **Failure probability.** (sure)
   - `failureBySegment` WalkedFacts node-state.ts:384 is stored as `errorRate: failureBySegment.get(…)` :328 and `NodeState.errorRate` :485.
   - solve.ts:313-315: "The same quantity the node panel calls `errorRate`". The system-level `availability` is `1 - errorRate` :351.
7. **Latency means p99.** (sure)
   - `latencyByNodeSegment` has no track in its name. solve.ts:308 reads `p99: worstAt(latencyByNodeSegment)`.
   - `latencyMs` node-state.ts:370 is "The worst segment's tail".
   - `p99Ms` (edge.ts:331), `downstreamP99Ms` (walk.ts:132) and "tail" are the same quantity.
   - p50 and "median" are one pair too. `Track` (edge.ts:535) is the name and `TRACKS[track]` is the number. The code also says "quantile" (:424), "level" (:472) and "track `q`" (:644). (likely)
8. **Retry multiplier.** (likely)
   - `attemptMultiplier` edge.ts:119, `unbudgetedMultiplier` :134, "m, the unbudgeted multiplier" :67.
   - `EdgeState.amplification = attemptedRps / baseRps` edge.ts:751 is its weighted form.
   - `attempts`, `retries`, `attemptedRps` (:522) and `permitted` (:125) are neighbours.
   - output.ts:58 says "Both were `amplification` before, and neither was amplification".
9. **Rate before retries.** (likely)
   - `baseRps` edge.ts:520, "base load" :61, "first-attempt load" `firstAttemptLoads` graph.ts:648, "logical request" edge.ts:479.
   - Same formula under `edgeContribution` edge.ts:285 and `edgeLoad` (ceiling.ts:255). `contributorsTo` and `sharePct` (node-state.ts:208, :237) read the same figure.
10. **Write multiplier.** (unsure)
    - `writeCostMultiplier` is passed as `copiesPerShard` design-index.ts:338. `writeChargeMultiplier` is held in a local named `writeCost` node-state.ts:44.
    - Both say a write costs more than a read.
    - `writeServiceRatio` (design-index.ts:343) is the local `writeSlowdown` node-state.ts:54 (sure).
11. **Utilisation under four names.** (likely)
    - `utilisation` graph.ts:474, "capacity ratio" solve.ts:413, `ratio` and `MAX_QUOTED_MULTIPLE` :428-435, `score`.
12. **Shard and partition.** (likely)
    - `shardCount`, `hottestShardShare` node-state.ts:42. Prose says "hot partition" :243 and "its partition" design-index.ts:297.
13. **Segment and request type.** (sure)
    - `segmentId` everywhere. User text says "request type" solve.ts:490 and "type" :505. Another comment says "traffic segment" design-index.ts:445.
    - User text "Fan-out, Share or Carries" (:508) is the code's `fanout`, `share`, `carries`.
14. **Breaker open share.** (likely)
    - `openFraction` edge.ts:207, `rejected` :438, "rejected share" :467, "open share" :810, `breakerRejectedRate` node-state.ts:295.
15. **Node, service and store.** (likely)
    - Code says node. User text says "services" solve.ts:540. Comments say "store" node-state.ts:242 and "database" :178.
16. **Settled load and the fixed point.**
    - `Settled.offered` graph.ts:506, "the fixed point" :16, "the answer" :502.
    - The old `converged: boolean` was dropped (output.ts:81-86). (likely)

## 2. Overloaded words

- **settled.** Four meanings:
  - Outcome `"settled"` (graph.ts:408).
  - `Settled` holds non-settled results too (:505).
  - `SettledNode` is a node shaped after a run that may not have settled (node-state.ts:111).
  - "settled fleet" is the scaled replica count (solve.ts:71).
- **iteration.** Three meanings: the whole process ("the iteration did not settle", graph.ts:440), one round's index (`iteration` :558), and the count (`Settled.iterations` :507).
- **pass.** One round (solve.ts:471), or one traversal ("One pass for the loads", edge.ts:762).
- **solve.** The `solve()` function (solve.ts:50). Or the iteration alone: "the solve's pass limit" :473, "The solve reached its pass limit" :518. The prefix `solve.` also sits on a registry rule: `solve.retry-storm` (edge.ts:56, rules/retry-storm.yaml:2).
- **fact.** `RoundFacts` (walk.ts:734), `WalkedFacts` (node-state.ts:368), `SolveFacts` (solve.ts:377), "facts about the solve" (:361).
- **rule.** `ruleId` on a solver finding (solve.ts:384) versus "(not a rule against the design)" (:31).
- **status.** `SolveStatus` (graph.ts:13) versus `NodeState["status"]` (node-state.ts:153).
- **ceiling.** Three meanings:
  - Capacity `effectiveRps` ("past its own ceiling", graph.ts:442).
  - "The operating ceiling, not the physical one" = `effectiveRps × shedAbove` (design-index.ts:238).
  - `Flow.ceilings`, the thread-pool rate cap (graph.ts:528).
  - User text says "capacity limit" (solve.ts:473) for the same idea.
- **shed.** Three meanings: node admission refusal (graph.ts:50, status "shedding" node-state.ts:173), edge `fallback: "shed"` (edge.ts:200), and breaker "shedding load" (edge.ts:810).
- **budget.** Four meanings:
  - Retry budget, a fraction (edge.ts:55).
  - `attemptBudget`, a count (:134).
  - "the caller's budget" for latency (:396, :704).
  - A timeout "a budget set from a same-region measurement" (:363).
- **residual.** The iteration gap (graph.ts:131) versus `residualFailure`, `p^N` (edge.ts:159).
- **share.** At least five meanings: `edge.share`, `sharePct` node-state.ts:237, `FLIP_SHARE` graph.ts:303, "shed share" edge.ts:467, `hottestShardShare`.
- **replicas.** `SettledNode.replicas` is the scaled count (node-state.ts:126). `toStatus` reads declared `settled.node.replicas` :155.
- **capacity.** `DesignIndexEntry.capacity` is the declared fleet. `SettledNode.capacity` (node-state.ts:116) is `capacityAt(entry, offeredRps)` (solve.ts:75).
- **queueDepth.** A declared bound (`resolved.queueDepth`, node-state.ts:362) versus the observed count (`NodeState.queueDepth` :463).
- **utilisation.** Uncharged `offeredHere / effectiveRps` (graph.ts:474) versus charged `chargedRps / effectiveRps` (solve.ts:97).
- **rate / Rates.** `SegmentRates` holds rps (graph.ts:68), but also latency ms and failure probability (solve.ts:216, :237).
- **entry.** `DesignIndexEntry` (graph.ts:460), the `entries` rate map (solve.ts:52), a workload record with `.source` (design-index.ts:419), "entry point" node (solve.ts:262).
- **source.** Edge origin (graph.ts:51), workload entry node (design-index.ts:419), and a no-capacity "traffic source" (design-index.ts:215, node-state.ts:157).
- **target.** A rate map (graph.ts:96), a `LatencyPair` (edge.ts:556), an id (design-index.ts:143).
- **reach.** Fraction down an edge (edge.ts:256), graph reachability (design-index.ts:143), `unreachedSegmentIds` (solve.ts:379).
- **seed.** `CycleSeed` (walk.ts:131) versus "a `Math.max` seeded at zero" (edge.ts:646).
- **floor.** Four meanings:
  - Epsilon denominator `CONVERGENCE_FLOOR_RPS` (graph.ts:140).
  - Damping floor 0.125 (:137).
  - Wrong-low answer (:545, :673).
  - Declared replicas under autoscale (node-state.ts:123).
- **next.** F(offered) (graph.ts:90) versus the damped value (:607). The same F(offered) is also `known`, `swept`, `undamped`.
- **previous.** The delta map (graph.ts:272), `RoundFacts` (:176), the seeds map (walk.ts:154).
- **synchronous.** `mode === "sync"` versus wait-eligible, which includes `awaited` async. design-index.ts:84 says "synchronous cycle", but `waitEligibleEdges` is built at :179 with `edge.awaited === true`. The same predicate is typed inline at :179 and named `isWaitEligible` at edge.ts:35.
- **caller.** Waits (design-index.ts:58). Or sends load: `callersFirst` "each node that sends it load" (:80), built from all `incomingEdges` (:95). `calleesFirst` uses wait-eligible edges only (:113). The two lists are not mirrors.
- **downstream.** Graph direction (graph.ts:314), "downstream terms" of latency (:28), causal ("Everything downstream of `offered`", :35).
- **amplified.** `amplification` (edge.ts:751) versus `fanoutAmplifiedFailure` (:188).
- **load.** Offered rate (graph.ts:109), `EdgeSegmentLoad` which holds `waitMs` and `reach` (edge.ts:518), `chargedLoad` (design-index.ts:306).
- **epsilon.** `RELATIVE_CONVERGENCE_EPSILON` versus `EPSILON` (edge.ts:140).

## 3. Mixed families

- **round / pass / iteration / step.** Not one meaning (see §1.1 and §2). graph.ts:17 says "One round is `walk.ts`". But `advanceRound` also covers `serveRound` and the edge loop (:79-104).
- **settled / converged / stable / calm.** `calmRounds` (:243) means "no sign flip", not settled. "flat" (:399) and "closing in" (solve.ts:518) are near-settled. The rest is one concept.
- **growing / diverging / oscillating.**
  - `growing` (:418).
  - `divergenceAt` (:452) and "the one that diverged" (:463) are an umbrella term for blame.
  - `Divergence.kind` is "growth-per-round" or "over-capacity" (:482-495).
  - solve.ts:452 says "'Moving' rather than 'growing'" on purpose. `isOscillating`, `hasOscillated` and `wasOscillating` (:271, :244, :603) are the sign-flip test.
- **offered / load / entries / next.** `offered` is the per-node rate map. `entries` is injected load (design-index.ts:404). `start` (graph.ts:647) is the first guess. `next` and `served` are separate. `offeredHere`, `offeredTotal` and `totalOffered` are locals for one total.
- **previous / last / prior / seed.**
  - `previousCeilingSearchRoots` (graph.ts:247) is passed as `startAt` (:73).
  - `previousSeeds` (:72) reads `previousFacts.cycleSeeds` (:599).
  - "last round's" (:224) differs from "the last pass" (solve.ts:543), the final round at the cap. "prior" is unused.
- **cycle / loop.** See §1.4. Also "loop" means feedback (graph.ts:54) and the iteration (:121).
- **sync / awaited / wait-eligible / blocking.** See §2 "synchronous". "blocked" appears once (node-state.ts:449).
- **callers / incoming / upstream; callees / outgoing / downstream.**
  - `incomingEdges` (design-index.ts:69) = every edge into a node.
  - "outgoing" is unused.
  - Also used: `target`, "child" (edge.ts:644), `ownsEachChild` (design-index.ts:134), "downstream service" (edge.ts:150).
  - "upstream" at graph.ts:210 and node-state.ts:167 means the caller. At edge.ts:149 it means "toward the caller".

## 4. Glossary seed (25 words)

1. offered: rate arriving at a node, per segment (graph.ts:68)
2. served: offered after shedding (design-index.ts:385)
3. entry rate: rate injected where a segment enters (design-index.ts:404)
4. segment: a request type with its own rates (design-index.ts:445)
5. round: one F(offered) step (graph.ts:35)
6. fixed point: offered load that survives one more round (graph.ts:16)
7. settle: iterate until the residual is small (graph.ts:553)
8. damping / alpha: step scale, 1 down to 0.125 (graph.ts:203)
9. oscillating: a sign flip in any segment delta (graph.ts:271)
10. outcome: settled, growing, oscillating or unfinished (graph.ts:402)
11. divergence: which node to blame, in what sense (graph.ts:452)
12. walk: per-round post-order latency and failure pass (graph.ts:17)
13. cycle: nodes that wait on themselves (design-index.ts:84)
14. cycle seed: last round's downstream terms (walk.ts:131)
15. wait-eligible edge: sync, or async with `awaited` (edge.ts:35)
16. caller wait: what a caller waits on an edge (edge.ts:525)
17. critical edge: edge whose wait sets the caller's wait (edge.ts:654)
18. attempt multiplier: expected tries per request (edge.ts:119)
19. residual failure: failure after all attempts (edge.ts:159)
20. reach: fraction of a source's requests taking an edge (edge.ts:256)
21. forwarded fraction: cache passes only misses (edge.ts:228)
22. breaker open fraction: asserted share rejected (edge.ts:207)
23. ceiling: rate a node can pass (graph.ts:442)
24. utilisation: charged load over `effectiveRps` (solve.ts:97)
25. finding: user-facing claim; solver finding or registry rule (solve.ts:383)

## 5. Could not classify

- `cycleNodeIds` (walk-found; graph.ts:535, walk.ts:864) versus `waitCycleNodeIds` (static; design-index.ts:142). I need to know whether `enteredCycle` marks exactly the nodes that reach themselves.
- `callerWaitMs`, `waitMs`, `edgeWaitMs` and "downstream wait". One quantity at different stages, or distinct? I need a worked case from `walk.ts`.
- `meanHold` and `occupancy`/`inFlight`, and `concurrency ratio` (node-state.ts:439) versus `inFlightRatio` (:153). Likely the same, but `walk.ts` was out of scope.
- `solve.retry-storm`: a registry rule (rules/retry-storm.yaml:2), still cited as a solver finding at edge.ts:56 and output.ts:41. I need to know whether the `solve.` prefix is a deliberate namespace.
- Stale doc: solve.ts:362 "the walk was truncated" describes a finding that no longer exists in `SOLVE_FINDINGS`. This is not a naming issue.

---

## Scout: MODEL.md, STE-TERMS.md, strategic-ddd.md, output.ts

Scope read in full: MODEL.md (848 lines), STE-TERMS.md (163), strategic-ddd.md (206), output.ts (512). The solver code was checked by grep only. Line numbers are the working tree. Short names: M = MODEL.md, S = STE-TERMS.md, D = strategic-ddd.md, O = output.ts, solver = packages/kzkt/src/simulation/solver/.

**1. Terms the documents fix**

- S has NO `Forbidden synonyms` table. It only says how to make one (S:105-108). The "do not use" signals are inside the Meaning column and in D:191-206 (an "Avoid" table).
- Solver-related rows in S:
  - backlog (S:41): work that waits in front of a node. It is the inspector row.
  - component (S:46): one kind of node that the registry defines.
  - derivation (S:51): the equation, its terms and the contributing edges.
  - fallback (S:54): a stale value, a default value, or nothing.
  - fan-out (S:55).
  - finding (S:57): what a rule reports. "Not an observation".
  - headroom (S:61): how far traffic can increase before the first node saturates, as a traffic multiplier.
  - objective (S:67): a p99, an error rate and so on. "JOURNEYS.md calls it a target".
  - partition (S:71): a part of an event stream. "The key-value store uses the word for a shard".
  - provenance (S:77): a default, an estimate, a vendor claim or a measurement.
  - event simulation (S:82).
  - request type (S:84): "MODEL.md calls it a segment".
  - retry budget (S:85): a fraction of the load with no retries.
  - rule (S:88): a check in the registry.
  - rung (S:89): one traffic multiplier on the ladder.
  - thread pool (S:96).
  - traffic multiplier (S:97): scales every request type that has a share.
  - workload (S:102): the traffic that a solve runs against.
- D "Avoid" rows that touch the solver:
  - `Outcome` and `.outcome` as a discriminant; use `Status` or `kind` (D:201-202).
  - `WorkloadInput`; use `Workload` (D:203).
  - `seed` (D:198).
  - `ComponentDef` (D:204).
- D glossary rows that touch the solver:
  - Derivation (D:174).
  - Traffic segment (D:176).
  - Traffic factor (D:177).
  - SLO / Objective (D:178).
  - Fixed point (D:179).
  - Amplification (D:180).
  - Skew penalty (D:181).
  - Model limit (D:182).
  - Confidence tier (D:183).

**2. Document term vs code identifier**

- Forbidden words that are still identifiers (sure):
  - `outcome: SolveStatus` is in O:92, and `isSettled(result: { outcome })` is at O:88. D:200-202 says `Status`, not `Outcome`, and never `.outcome`. solver/solve.ts:160 and solver/graph.ts:508 write it too.
  - `WorkloadInput` is imported at O:10 and used at O:28. D:203 says `Workload`. The type is declared at workload.ts:73 and workload.ts:117.
- segment / request type / traffic segment (sure). S:84 says "request type", M:594 says `bySegment`, and D:176 says "Traffic segment". The solver uses `segment` (145 lines), `bySegment`, `segmentId` and `writeSegmentIds`. User-facing text uses "request type" at solve.ts:490. O:105 says "each request type", right beside `bySegment` at O:112. M:26 says "workload segment".
- traffic multiplier / traffic factor / rung (sure). S:97 says "traffic multiplier", while M:26, D:177 and O:31 say "traffic factor" (`trafficFactor`). The solver has no `trafficMultiplier`. S:89 says "rung" and the code says `TRAFFIC_LADDER` and "rungs" (traffic-sweep.ts:31, outside solver/). M:216 says "traffic ladder".
- derivation / trace / working (sure). S:51, D:174 and O:328 say Derivation. The field is `trace?: Derivation` (O:325), and the comments say "The solver's working" (O:318) and "the trace" (O:322). node-state.ts:510 writes `trace: utilisationDerivation(...)`.
- rule / ruleId (sure). S:88 says a rule is a registry check. `Finding.ruleId` (O:507) also names solver findings: solve.ts:467 `solve.did-not-converge` and solve.ts:500 `solve.oscillates`. M:37 says rules are "not part of the model". S:57 and D:173 say a finding is a rule's output, but M:35 lists "findings the solve itself can make".
- partition / shard (sure). S:71 reserves "partition" for event streams. M:82 ("a partition is readable…"), M:84 and D:88 ("hot partition") use it for a sharded store. M:83, M:85 and the code use "shard" (`hottestShardShare`, `shardCount`, `oneShardCeiling`).
- backlog / queued / queueDepth (likely). M:234 says "`backlog` is `NodeState.queueDepth`", and the label was `queued` before (M:236). M:178 and M:230 still write "Queued 0". The code has no `backlog` identifier. The one hit, walk.ts:275, is a comment.
- ceiling / capacity / throughput / rate (likely). M:48-49 says "throughput ceiling" and "admission ceiling". The code says `rpsPerReplica`, `nominalRps`, `effectiveRps` and `ResolvedCapacity`, and `ceiling` (108 lines) names a pool-bound served rate in solver/ceiling.ts. M:833 "thread pool ceiling" is the only M line near that file's concept. ceiling.ts:22 cites "MODEL.md §1.3".
- hold / wait (likely). The code has `meanHoldMs`, `meanHoldIn` and `poolWaitMs`. M:238 says "mean total wait" (the W of Little's Law) and has no noun "hold". ceiling.ts:22 cites M §1.3 for "its hold".
- converged / settled (sure). O:45 says `settled`. The code has `hasConverged` (graph.ts:145) and the finding id `did-not-converge` (solve.ts:467). M:35 says "did it converge" and M:551 says "Convergence". O:81-87 records that `converged: boolean` was removed.
- round / iteration / pass (sure). M:29 says "round" and M:547 says "Iterate". O has `iterations` (O:93) beside `growthPerRound` (O:75). The code has `advanceRound` and `MAX_ITERATIONS`. User text says "pass" (solve.ts:462, 474, 477).
- cost weight / costUnits (likely). M:49, M:597 and M:620 say "cost weight". O and the code say `costUnits`.
- headroom (S:61) vs "throughput headroom" (M:182, M:189, M:691 "headroom label"; node-state.ts:176 and 188). Those are two different things, see section 5.

**3. Synonyms inside the documents**

- segment / request type / traffic segment / "type" (M:26, M:594, M:655, S:84, D:176).
- traffic factor (M:26, M:657, D:177) / traffic multiplier (S:97) / "traffic factor" in O:31 / rung (S:89, M:648) / ladder.
- ρ / utilisation / "how full": M:90 "Utilisation", M:127 "ρ is three quantities", M:263 "ρ".
- fixed point (M:28) / steady state (M:574, "second steady state", O:458 "steady state") / settled.
- partition / shard (see section 2).
- ceiling / capacity / "rate" / "throughput": M:48-49 and M:549 "capacity ceiling" (M:581).
- error rate / failure: M:416 and M:595 `errorRate` and "walked failure"; M:419 "edge failure".
- cost weight / costUnits / weight (M:620, M:627).
- "queue" words:
  - `queueDepth`, backlog, queued, `in queue`, `waiting` (M:227-236).
  - The legend word "Waiting" for status `queueing` (M:165).
  - The row `waiting`, which is the downstream half (M:231).
- fixed point / "retry loop" (D:179 limits it to the retry loop). M:28-31 iterates offered load over all edges.
- objective / SLO / target (S:67, D:178).
- finding / observation (S:57, S:68). These are deliberately split.
- provenance / confidence tier / tier: see section 6.

**4. Public names in output.ts**

- Run result:
  - `outcome` (a `SolveStatus` of `settled`, `growing`, `oscillating` or `unfinished`).
  - `iterations`.
  - `divergence` (`kind: "over-capacity" | "growth-per-round"`, with `utilisation` or `growthPerRound`).
  - `findings`.
  - The status word, the type word and the field word differ (Status, Outcome). The finding ids differ again: `did-not-converge` is raised for `growing` (solve.ts:482), `still-settling` for `unfinished`, and `oscillates` for `oscillating`.
- Headline (`system`):
  - `totalRps` is the sum of the entry rates (M:591), yet M:34 calls it "throughput".
  - `p50`, `p95`, `p99` have no "latency" and no "Ms". `bySegment` is `{p50, p99}`.
  - `errorRate`, `availability`, `costUnits`.
- Node load:
  - `offeredRps`, `servedRps`, `utilisation` (the comment says ">1 means saturated", O:183). M:163 and node-state.ts:163 say ρ ≥ 1.
  - `queueDepth`.
  - `occupancy: {inFlight, limit}`.
  - `replicas`.
  - `costUnits` (a node total). The registry `costUnits` is per replica (O:304). Both carry one name for two quantities.
- Node latency:
  - `latencyMs` is the p99 (M:616 "only the tail was in the state") but has no "P99". Its sibling is `latencyP50Ms` (O:209).
  - `latencyBreakdownMs: LatencySplit` holds `serviceMs`, `queueingMs` and `downstreamMs`. The registry name is `serviceTimeMs`.
- Node error:
  - `errorRate`.
  - `errorBreakdown: ErrorBreakdown` holds `nodeRate`, `inheritedRate` and `breakerRejectedRate`. The first two have no "error" in the name. The code uses `failureRate` (35 lines), `nodeFailureRate` and `inheritedFailureRate`.
  - The field is "Breakdown" and the type beside the latency one is "Split".
- Node extras: `evenlyDistributedUtilisation`, `skewPenalty`, `hitRate`, and `trace`.
- Edge:
  - `attemptedRps` and `baseRps`.
  - `amplification`.
  - `timeoutRate`.
  - `callerWaitMs: {p50, p99}`.
  - `setsCallerWait: {p50, p99}`.
  - The per-segment object uses `waitMs` for what the headline calls `callerWaitMs`, with the same shape (O:386 vs O:420).
- Edge and node units: `Rps`, `Ms`, `Rate` and `Pct` suffixes are mixed. `sharePct` (O:341) is a percentage, while every other proportion is a 0-1 fraction. `utilisation` has no unit and no percent mark.
- Derivation: `terms[].fromEdge` and `contributors[].edgeId` both name an edge id (O:338, O:341).
- `bySegment` appears on `system`, `NodeState` and `EdgeState` with three different value shapes: `{p50, p99}`, `{offeredRps, servedRps, errorRate}`, and an edge object with `attemptedRps`, `baseRps`, `timeoutRate`, `waitMs` and `setsCallerWait`.
- Finding: `ruleId`, `severity`, `subjects`, `title`, `message`, `explain`.

**5. Overloaded words**

- `queueing`: the node status (in-flight ≥ concurrency × replicas, M:165), and `queueingMs` (the queueing factor plus the drain plateau, O:143; M:227). They are different quantities.
- `queueDepth`: the declared queue in the registry (M:115) and the card's overflow figure (M:123, M:234; O:197).
- `shed`: `shedAbove` (a threshold), shed rate (M:420), status `shedding` (M:164), and `shed` as a fallback kind (M:423, M:454; edge.ts:441).
- `share`: edge share (M:402, "`share` absent is 1"), a segment's share of the traffic factor (M:657, S:84), `sharePct` (O:341), `hottestShardShare`, and `contendedShare` (M:268).
- `server`: M/M/c `parallelServers` (M:61, M:263, M:757) and the component "App Server" (M:168).
- `service`: service time (M:57), S:95 "a service that gets", and M:755 "A service has parallel servers".
- `ceiling`: a generic throughput limit (M:48, M:160) and the pool-bound served rate (solver/ceiling.ts, `ceilings` in walk.ts:159).
- `budget`: retry budget (M:436, S:85), the caller's latency budget (O:414), and the timeout (M:452).
- `cost`: `costUnits` (M:86) and `writeCostMultiplier` (node.ts:438). The second is the replication charge.
- `multiplier`: traffic multiplier (S:97), `attemptMultiplier`, and `writeCostMultiplier`.
- `limit`: S:79 quota, S:67 objective, `occupancy.limit` (O:199), and `toModelLimits` / "Model limit" (D:182).
- `headroom`: S:61 (a traffic multiplier before the first node saturates) vs M:182 and M:189 (spare utilisation on one node). `components/canvas/headroom.tsx` is the third site (traffic-sweep.ts:15).
- `component`: S:46 and D:171 (a kind of block), vs M:209 (an instance of a node).
- `finding`: a rule's output (S:57, D:173) vs a solver output (M:35, O:505).

**6. Could not classify**

- provenance (S:77; M:267 `provenance.source`) / confidence tier (D:183: three values, none of them `benchmarked`) / tier (M:267 `benchmarked`). I need the registry schema to say if these are one field.
- headroom (S:61: first node saturates) vs breaking point (M:648: first rung where the status is not idle or healthy). I need to know if "saturates" means the status `saturated` or any status that is not healthy.
- `openFraction` (M:403, design field), `breakerOpenFraction` (6 uses in solver/), "open share" (edge.ts:810), and `breakerRejectedRate` (O:170). They are probably related. I could not see if the last one is reach-weighted.
- `serviceMs` (O:141) vs the registry `serviceTimeMs`. `serviceMs` sums to `latencyMs`, which is the p99. I need to know whether `serviceMs` is the p99 of the service pair.
- `Divergence.utilisation` (O:65: "the same quantity as `NodeState.utilisation`"). graph.ts:474 divides `offeredHere` by `effectiveRps`. solve.ts:97 divides `chargedRps`. M:142 says every reader charges writes. I did not verify whether `offeredHere` is charged.
- Rename history appears inside the files: `converged` removed (O:81), `hottestShardUtilisation` replaced (O:238), `breakerOpen` removed (O:440), "Both were `amplification`" (O:58), `Scene` to `Design` (D:164), the label `queued` to `backlog` (M:234-236), and the `queueing` threshold of 0.7 (M:175). I can list dates and counts, but I cannot tell if the churn came from one cause.

---

## Scout: rename history in git

Scope: committed history only. Old paths followed: `src/engine/solve/` (07-31) -> `src/engine/solver/` (d6fcfb79, 08-01) -> `src/simulation/solver/` (030686fc, 08-05) -> `packages/kzkt/src/simulation/solver/` (eeba610a, 08-20). Output file: `src/engine/schema/solver-output.ts` -> `src/simulation/output.ts` (030686fc) -> `packages/kzkt/...` (eeba610a). 133 distinct commits touch these paths (07-31 to 12-06): 3 in July, 92 in Aug, 35 in Sep, 3 in Dec. Per-file counts via --follow at the new path: solve.ts 55 (07-31 to 12-05), node.ts 38 (08-06 to 12-06), edge.ts 22, graph.ts 21 (08-06 to 09-08), walk.ts 18 (08-30 to 09-11), design-index.ts 12 (08-30 to 09-11), node-state.ts 9 (08-31 to 12-05), output.ts 36 (08-02 to 12-05).

Method: I ran a word-level diff on each commit's solver/output paths. I looked for pairs where one identifier was removed and another added in the same place. I then confirmed each with `git log -S` first/last-appearance dates and `git grep` at HEAD. All dates are 2026.

## 1. Renames found

Hash/date is the commit that did the rename. The file is the one the rename touched.

| Old -> New                                                                                                                                                                 | Concept                                                    | Commit, date                                                      | File                         | Cert.                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------- |
| fact -> settled; facts -> settledNodes                                                                                                                                     | per-node settled state in the round                        | b50801c6, 08-02                                                   | solve.ts, node.ts            | sure                                                    |
| raw -> undamped; rawDelta -> undampedDelta; rawDeltaOf -> undampedDeltaOf                                                                                                  | convergence delta                                          | b50801c6, 08-02                                                   | solve.ts                     | sure                                                    |
| round -> advanceRound                                                                                                                                                      | round step function                                        | b50801c6, 08-02                                                   | solve.ts                     | sure                                                    |
| Flow -> Settled                                                                                                                                                            | solve intermediate type (Flow was split, not only renamed) | b50801c6, 08-02                                                   | solve.ts                     | likely                                                  |
| hottestShardUtilisation(Of) -> evenlyDistributedUtilisation(Of)                                                                                                            | utilisation figure for a sharded store                     | ab1bd028, 08-02                                                   | node.ts, output.ts           | likely (HEAD comment says the old field was dropped)    |
| amplification -> growthPerRound; growthPerRound (local) -> movedThisRound                                                                                                  | divergence number                                          | 2c99399c, 08-02                                                   | solve.ts, output.ts          | likely                                                  |
| ComponentDef -> CapacitySpec                                                                                                                                               | capacity input type                                        | f671308d, 08-01                                                   | node.ts                      | likely                                                  |
| CapacitySpec -> ResolvedCapacity                                                                                                                                           | resolved capacity type                                     | 8f1976df, 08-02                                                   | node.ts                      | likely (CapacitySpec also still existed until 60651db1) |
| class -> segment (about 25 identifiers: classId, ClassRates, byClass, offeredByClass, isWriteClass, and others; by-class.ts -> by-segment.ts)                              | traffic class                                              | ec8e1777, 08-06                                                   | all solver files, output.ts  | sure                                                    |
| syncOutEdges -> waitEligibleEdges                                                                                                                                          | design-index edge list                                     | f6a409ba, 08-06                                                   | graph.ts                     | sure                                                    |
| SceneIndex -> DesignIndex; SceneIndexEntry -> DesignIndexEntry                                                                                                             | design index type                                          | 844fda6a, 08-05                                                   | solver                       | sure                                                    |
| xOf/xFor -> xFrom (totalOf, capacityOf, statusFor, sigmaOf, meanOf, modelLimitsOf, classIdsOf, writeClassIdsOf, undampedDeltaOf, and more)                                 | conversion helper names                                    | e3a87137, 08-06                                                   | solver                       | sure                                                    |
| xFrom -> toX (capacityFrom, statusFrom, sigmaFrom, meanFrom, nodeStateFrom, edgeStateFrom, segmentIdsFrom, undampedDeltaFrom, queueDepthFrom, and more; 12+ in the solver) | same helpers                                               | 18b3527c, 08-25                                                   | solver                       | sure                                                    |
| SolveOutcome -> SolveStatus; worstOf -> worstClause; latencyOf -> nodeLatency; latencySplitOf -> nodeLatencySplit; asMultipleOf -> asMultiple                              | type and helper names                                      | ab54961f, 08-25                                                   | output.ts, solve.ts, node.ts | sure                                                    |
| reachOf -> edgeReach                                                                                                                                                       | reach helper                                               | ab54961f, 08-25                                                   | edge.ts                      | likely (06c6ba94 says the walk's reachOf is now inline) |
| servedFrom -> servedRates; latencyP50Of -> nodeLatencyP50                                                                                                                  | helpers                                                    | d0d5da42, 08-25                                                   | graph.ts, node.ts            | sure                                                    |
| WorkloadSpec -> Workload; ComponentDef -> ComponentDefinition                                                                                                              | input types                                                | b1bc3e5b, 08-25                                                   | solver                       | sure                                                    |
| CapacitySpec -> DeclaredCapacity; Workload -> WorkloadInput; SolveFindingSpec -> SolveFinding; ParamSpec -> Param                                                          | type vocabulary                                            | 60651db1, 08-25                                                   | solver                       | sure                                                    |
| ownRate -> nodeRate; ownFailureRate -> nodeFailureRate; ownServiceP99/P50 -> serviceP99/P50; ownP50 -> nodeP50                                                             | node-local terms                                           | 1c23c925, 08-14                                                   | node.ts, edge.ts, graph.ts   | sure                                                    |
| truncatedCycleNodeIds -> unsettledCycleNodeIds; wasTruncatedByCycleGuard removed                                                                                           | cycle result                                               | 211b98bd, 08-30                                                   | walk.ts, solve.ts            | sure for the first, likely for the second               |
| QUEUEING_UTILISATION -> DEFAULT_AUTOSCALE_TARGET (both 0.7)                                                                                                                | threshold constant                                         | 4c778a21, 09-01                                                   | node.ts                      | sure                                                    |
| writeCostMultiplier -> writeChargeMultiplier                                                                                                                               | write cost factor                                          | 724dc9a7, 09-03                                                   | node.ts                      | sure                                                    |
| edgeWaitMs -> edgeWaitByQuantile; retriedWaitMs -> fitRetriedWait                                                                                                          | retried wait                                               | ed79b1c0, 09-03                                                   | edge.ts                      | likely                                                  |
| budget -> attemptBudget                                                                                                                                                    | retry budget                                               | 6384fb06, 08-30                                                   | edge.ts                      | likely                                                  |
| queueingFactor -> nodeCongestion                                                                                                                                           | congestion multiplier                                      | 0929582a added the new name; bee2fab9 removed the old, both 09-01 | node.ts                      | likely (a replacement, not a pure rename)               |
| queueingFactorAtParallelism -> serviceTimeVariability                                                                                                                      | Kingman variability term                                   | bb06dd17, 09-01                                                   | node.ts                      | likely (a replacement)                                  |
| residuals -> inheritedFailureRate; forwardedFraction -> edgeReach                                                                                                          | edge terms                                                 | 2de1f3c9 (08-04); 935a7b6e (08-03)                                | edge.ts                      | likely (the second pair is a weak match)                |

Prose-only renames in solver comments and copy:

- callee -> downstream (292de4ac, 08-14).
- reader -> user (688244ea, 09-11, 13 places).
- readout -> reading (96a8dd03, 08-25, 3 places).
- "traffic segment" -> "request type" in finding text (8f90d893, 09-17). Identifiers stayed `segment`.

File and folder renames:

- `solve/` -> `solver/` (d6fcfb79, 08-01).
- `solver-output.ts` -> `output.ts` (030686fc, 08-05).
- 17 files folded into 7 "by graph vocabulary" (b76e8313, 08-06).
- by-class.ts -> by-segment.ts (ec8e1777).

## 2. Concepts renamed more than once

- Delta helper: rawDeltaOf -> undampedDeltaOf (b50801c6, 08-02) -> undampedDeltaFrom (e3a87137, 08-06) -> toUndampedDelta (18b3527c, 08-25). The first name dates from f5b95815 (08-01). That is 3 renames in 24 days.
- Segment-ids helper: classIdsOf -> classIdsFrom (e3a87137, 08-06) -> segmentIdsFrom (ec8e1777, 08-06, same day) -> toSegmentIds (18b3527c, 08-25). writeClassIdsOf follows the same chain.
- Capacity helper: capacityOf -> capacityFrom (e3a87137) -> toCapacity (18b3527c). statusFor, sigmaOf, meanOf and modelLimitsOf follow the same 2-step path.
- Total-rate helper: totalOf -> totalFrom (e3a87137, 08-06) -> totalRate (ec8e1777, 08-06). In between, 73449974 (08-02) did totalOf -> totalAt, and 29ba8176 swapped rates and totalAt around. I did not untangle that part.
- Sharded utilisation: hottestShardUtilisationOf -> evenlyDistributedUtilisationOf (ab1bd028, 08-02) -> ...From (e3a87137, 08-06) -> toEvenlyDistributedUtilisation (18b3527c, as seen at HEAD in node-state.ts).
- Workload type: WorkloadSpec -> Workload (b1bc3e5b) -> WorkloadInput (60651db1), both on 08-25.
- `CapacitySpec` was replaced by ResolvedCapacity (8f1976df, 08-02) and by DeclaredCapacity (60651db1, 08-25). I did not resolve whether those are the same type.
- Edge wait: waitMsFor -> edgeWaitMs (e3a87137, 08-06) -> edgeWaitByQuantile (ed79b1c0, 09-03).
- Node-local "own": own* -> node* (1c23c925, 08-14). The prose "own" was changed to "nodeP99" by the same replacement and put back on 08-31 (see section 4).
- Cycle node ids: truncatedCycleNodeIds -> unboundedCycleNodeIds (named in a doc comment in 211b98bd, 08-30) -> unsettledCycleNodeIds (code in the same commit). 06c6ba94 (08-31) fixed the doc reference.
- Directory: `solve/` -> `solver/` -> `src/simulation/solver/` -> `packages/kzkt/...`.
- File back-and-forth: design-index.ts was deleted in the 17-to-7 consolidation (b76e8313, 08-06) and created again in 211b98bd (08-30).

## 3. Counts

I found about 85 identifier old -> new pairs, in 24 commits, between 08-01 and 09-03. This is a floor, not a total. For the mass sweeps (ec8e1777, e3a87137, 18b3527c) I read only the top 10 to 25 pairs of each, and the sweeps are larger. Eight sweep-style commits carry most of it: b50801c6, ec8e1777, e3a87137, 18b3527c, ab54961f, d0d5da42, 60651db1, 1c23c925. After 09-03 I found no identifier rename in the solver or output files. Later commits only changed prose (09-11, 09-17), added fields (953475e0 `latencyP50Ms`, 12-05) or edited copy (eca62a92).

Traced identifiers with no rename seen, and still at HEAD: servedRps, latencyMs, latencyP50Ms, downstreamMs, effectiveRps, rpsPerReplica, utilisation, congestion, chargedLoad, RoundFacts, resolveRoundFacts, RoundWalk, iterations, settled, growing, errorRate, shedRate, status, and the field `outcome`. That is 19.

Traced names that came from a rename and have not changed since: DesignIndex, advanceRound, waitEligibleEdges, SolveStatus, nodeCongestion.

Not checked:

- Test files.
- Renames where the old and new names were not at the same spot in the diff.
- Commits outside the path lists above, for example registry or design files that the solver reads.
- The long tail of the three mass sweeps.
- Where a rename is only inferred from `-S` dates.

## 4. Names that coexisted

- `Of`, `For`, `From` and `to` helpers (e3a87137, 08-06, to 18b3527c, 08-25). After e3a87137, latencyOf, latencyP50Of, worstOf, latencySplitOf and reachOf were still `xOf`. `servedFrom` already existed from 07-31 (ee2978bc). So 3 conventions lived together for 19 days.
- `Facts` and `settled`. After b50801c6 the types `RoundFacts` and `resolveRoundFacts` and the local `facts` stayed, next to `settledNodes`. They are still at HEAD in graph.ts and walk.ts.
- `outcome` and `Status`. ab54961f renamed the type to `SolveStatus`. The field is still `outcome: SolveStatus` at HEAD, in output.ts line 92.
- `segment` in code and "request type" in copy. Code has used `segment` since ec8e1777 (08-06). User-facing text moved to "request type" on 09-17 (8f90d893). HEAD has 158 `segment` hits against 7 "request type" hits in these paths.
- 1c23c925 (08-14) swapped "own" for "nodeP99" in prose as well as in code. This broke about 20 comment sentences. They were restored in 06c6ba94 (08-31), 17 days later.
- e3a87137 (08-06) turned `totalOffered` into `totalFromfered` in `classifyStalledOutcome`. It was fixed in 06c6ba94 (08-31), 25 days later.
- 06c6ba94 also fixed doc references to dead names: Flow.unboundedCycleNodeIds, waitMsFor and reachOf.
- `queueingFactor` and `nodeCongestion` shared one commit state (0929582a, 09-01 14:41, to bee2fab9, 16:11). `queueingFactorAtParallelism` lived 7 minutes (7eee7003 14:05 to bb06dd17 14:12).
- `hottestShardUtilisation` is still mentioned in a comment at output.ts line 241 at HEAD.

## 5. What the history does not show

- Any identifier rename in the solver or output files after 09-03.
- Any rename of servedRps, latencyMs, latencyP50Ms, downstreamMs, effectiveRps, rpsPerReplica, utilisation, congestion, chargedLoad, RoundWalk, iterations, errorRate or shedRate.
- `offered` -> `chargedRps`. 9403b9dd (08-17) added `chargedRps` and kept `offeredRps` ("stays the..."). `offeredTotal` -> `chargedOffered` (2c03d16e) is also an added concept, not a rename. I counted neither.
- `serviceTimeMs` -> `serviceTimeP50Ms` (f8aedba1). This split one field in two. `serviceTimeMs` is still at HEAD, so I did not count it.
- Retired-word evidence from 'forge' did not turn up in the solver or output files. The solver-relevant retired words are "traffic class", "callee", "own", "reader", "readout" and the "floor" wording for cycle latency (211b98bd subject).
- The `Container` -> `Group` rename (8daf2eb9) does not touch the solver files.
