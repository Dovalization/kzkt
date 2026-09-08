# Phase 46 — the three numbers the sizing claim was sequenced behind

**Built 2026-08-31. Closed 2026-08-31.** Eleven commits, one day, and no new capability that
was not already named in writing before it started.

`ROADMAP.md`'s "not a sizing tool is retired" entry, landed the same morning, ended with a
sequence rather than an announcement:

> So the claim is sequenced rather than announced: network latency on an edge first, because
> it falsifies something already promised; a settable `serviceTimeMs` pair second, because a
> measured tail has nowhere to go today; load-dependent cost third.

This is those three. They are one phase because they are one argument — a conditional claim
is worth nothing until the conditions can be stated — and because each of them turned out to
be a different KIND of gap, which is the part worth keeping.

---

## 1. What each gap actually was

| Named as                          | What it turned out to be                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| a network hop is priced at zero   | **inexpressible.** Nothing in a `Design` could say a hop cost anything.             |
| a measured tail has nowhere to go | **expressible but discarded.** The importer read both quantiles and threw one away. |
| `costUnits` is invariant to load  | **a right number under a missing mode.** A fixed fleet's bill really does not move. |

Only the first was a defect in the ordinary sense. The second was a field that took one
number where the solver read two. The third was not wrong at all: every node in every design
was a fixed fleet, so the invariance was correct and the model simply had no other mode.

**That third reading cost a round trip to establish and is the reason this document exists.**
The entry's own words — "the opposite of how an autoscaled system answers traffic" — name the
cause, and the metric it complained about names the symptom. Fixing the symptom (a
per-request cost term) would have left the model still answering every spike by shedding.

---

## 2. `Edge.networkMs` — the wire, priced

Scalar where every other numeric edge field is `bySegment`, because propagation delay belongs
to the LINK: reads and writes to the same replica in the same region pay the same round trip.
Payload size does differ by segment, and that is a bandwidth model, which there isn't one of.

**A constant shifts a distribution without stretching it**, so all three sites are exact
rather than fitted, and each is exact for its own reason:

- **The timeout threshold**, because `P(rtt + X > T) = P(X > T − rtt)`. The shift goes on the
  THRESHOLD rather than the pair — a log-normal refitted to a shifted pair is a different
  distribution, where reading the same one at a different point is the same distribution.
- **Fan-out**, because `max(rtt + Xᵢ) = rtt + max(Xᵢ)`. `maxOfN` still runs on the target's
  own pair and the wire goes on after, which is what let the walk and the `EdgeState`
  reconstruction both pick it up without either being told.
- **The retried convolution**, because a shift leaves the variance alone. `attemptMoments`
  truncates at what the budget leaves, then adds the wire back to the mean only.

**It is spent inside `timeoutMs`, not added to it**, and that is the whole interest. A
caller's timer starts when it sends, so the same three-hop chain under a 100 ms budget is
fine in one rack and times out **100% of the time** across an ocean — the real failure of a
timeout measured in one region and deployed across the Atlantic.

### The `NaN` that arrives as a zero

A budget shorter than the round trip makes the cap on the service's own draw negative, and
`Math.log` of that is `NaN`. Measured without the guard, the answer is not `NaN` but **zero**:
`NaN < quantile` is false at every bisection step, so the bracket never leaves its floor and a
call that spends its entire budget three times over is reported as free. A visible `NaN`
would have been the kinder failure. Five of six mutations were caught by the tests as first
written; this was the sixth and the only one whose absence was silent.

---

## 3. The service-time pair — a measurement is not a correction

`serviceTimeMs` took one number, the p50, and the resolver scaled the registry's own p99/p50
ratio on top of it. That is the right guess for somebody tuning a leaner handler — a whole
curve shifts — and it stays the behaviour when only the median is stated. It was the wrong
guess for a measurement: real tails run flatter than generic shapes, so a service whose
measured ratio is 1.5 was handed the app server's 3.75.

| stated  | p50              | p99                       |
| ------- | ---------------- | ------------------------- |
| neither | registry default | registry default          |
| p50     | as stated        | scaled, keeping the ratio |
| p99     | registry default | as stated                 |
| both    | as stated        | as stated                 |

**The order-independence is structural, not a convention to remember.** Params fold in
registry-declared order, so a component listing its p99 above its p50 would have had the
p50's scaling overwrite a stated tail. Overrides are collected before any is applied, and
both fields share ONE arm that rebuilds the whole pair — whichever runs last computes the
same answer. A comment would have been the other option, and would have rotted.

### The rename, and why the format owns it

`serviceTimeMs` meant the p50 and never said so, which is the confusion that let the
invention happen quietly. Renaming it is a REGISTRY change — `FORMAT.md` §5.3 calls param
keys registry references and the format does not enumerate them — but it lands in files
somebody wrote last year, and a key nothing resolves is not inert: `assertDesignIntegrity`
reports it while the solver quietly substitutes the component's default.

So the format owns the repair, at `sdc/design@4`, renaming under `params` **and** under
`provenance`. Missing the second would have been worse than losing the claim: a `measured`
source stranded on a param that no longer exists reports a measurement for a number the
registry supplied.

### `provenance` stops being decorative

It had been in the schema since `@1`, written by both importers, read by nothing — while
`ROADMAP.md` called it "the mechanism for saying which is which" in the argument that makes
the sizing claim per-figure rather than a mode. The importer writes the measured pair now and
the inspector draws a mark beside the field, so a design where the store was measured and the
app server guessed says so on its face.

Two guards on the writing, both pointing away from flattery. A quantile that measured **zero**
is not written — that is clock skew clamped, or a span nobody timed. And a **p99 from fewer
than a hundred spans** is not written either: nearest-rank puts it at `floor(n × 0.99)`, so
below a hundred it is the slowest span you happened to catch, which reads faster than the real
tail. The median has no such bias and carries no threshold.

---

## 4. `Node.autoscale` — the mode the model was missing

Opt-in, absent means a fixed fleet, `sdc/design@5`. `replicas` becomes the floor without
changing meaning; `maxReplicas` is required, because an autoscaler with no ceiling is not a
thing anyone deploys and a reader cannot tell a fleet that is coping from one that has run
out of room.

### What the scaler is not allowed to see

`scaledReplicas` sizes for the offered load against a per-replica rate at a target
utilisation — a planner's arithmetic — and is **blind to the shard skew and replication cost
`toCapacity` knows about**. That blindness is the decision, not a simplification:

- Feeding the penalised `effectiveRps` back would scale to the ceiling forever, chasing a
  utilisation more machines cannot lower. Neither what an autoscaler does nor anything anyone
  would recognise.
- Sizing for the traffic instead means a hot-partition store scales to a sensible count and
  **still saturates** — which is what happens to people, and is why `keySkew`'s finding
  survives autoscaling rather than being papered over by it.

Offered rather than served, symmetrically: a shedding fleet serves less than it is asked for,
so scaling on served would hold the shedding steady — the thing that would justify more
machines is exactly what the shedding suppresses.

### The wall stops hiding behind the tier in front of it

This is what the feature is worth, and it is not that the numbers improve. `ingest.write-path`
at 9.5× on the board: the gateway grows ×2 → ×5 and the API tier ×6 → ×23, both comfortable,
and the single red figure anywhere is the event store at 384% on the one replica it will
always have. At a fixed fleet every one of those tiers is red and the reader has to guess.

The chain fixture says it in one assertion: **you can pay 24% more for 24% less latency and
not fix a single error**, because `db` is one replica behind a fan-out of three. A decision
somebody can act on, where two saturated tiers was a shrug.

### The retune, and the number that got worse

All three starters with a fleet autoscale their stateless tiers. **Every pinned assertion in
`scenario-solve.test.ts` survived untouched**, and that was not luck: the lessons live at
1×–4×, where the fleets sit at their floor and the arithmetic is the one it always was.

```
                    ── fixed ──          ── autoscaled ──
checkout.fan-out    8x   470ms 57.85%    380ms 57.85%   cost 22.0 → 41.0
                   16x   513ms 86.12%    459ms 96.46%   cost 22.0 → 60.4
feed.read-path     16x   405ms 31.80%    320ms 34.18%   cost 27.8 → 33.8
ingest.write-path  16x   885ms 85.87%    306ms 83.51%   cost 16.7 → 55.1
```

**checkout at 16× reads worse — 86.1% errors to 96.5% — and it is truthful.** `orders` was at
160% and shedding, so it had been an accidental load shedder; scaling it sends `records` from
76k to 149k offered, and `records` cannot grow. Removing a bottleneck and finding the next one
worse is a real and well-documented thing to do to a system, and this scenario is called "the
checkout that retries itself down", so a bigger storm is its lesson rather than a
contradiction of it. Recorded because a shipped scenario reading worse at high traffic is the
kind of thing that looks like a defect six months from now.

---

## 5. Three versions in one day, and what the machinery cost

`FORMAT.md` §8.1 rule 0 bumps the schema for every addition, so this phase shipped `@3`
(`networkMs`), `@4` (the rename) and `@5` (`autoscale`). Two of those steps are identity.

**The first one nearly took every annotation in the world.** §8.4 drops a document's source
positions when it is migrated, on the sound reasoning that a migration rewrites values. An
optional field makes every `@2` file migrate — so every existing file would have lost its
`kzkt check` annotations on the day an unrelated field shipped.

The rule was too strong in the direction that costs users something. **A step that moves
nothing is not a migration**, tested by reference: a step that transforms builds a new object,
one that does not returns its argument. Conservative in the safe direction — a
rebuilt-but-identical value loses positions, which is a lost annotation rather than a wrong
one. It came back immediately: the `@3 → @4` step's first draft rebuilt unconditionally, and
the contract written an hour earlier is what caught it.

**§8.2 stopped being advice and became code.** "A writer emits the lowest version able to
express what the document contains" had been true by accident, because with one version there
was nothing to choose and the writer wrote a literal. It is a function now, tested
highest-first, and the four shipped designs still declare `@2` where nothing in them needs
more.

---

## 6. What the tests could not have told me

Every one of these was found by opening the app, which is `docs/roadmaps/40-propose-from-the-canvas.md`'s rule
holding for the fourth phase running.

- A `size-3` ruler as the provenance mark rendered as a smudge. Then a text badge read as a
  label rather than a source. Neither is a question a test asks.
- The node card showed the fleet that RAN while the stepper set the FLOOR — one control, two
  numbers, one of them invisible. The stepper is suppressed on an autoscaled node and the
  count stays a reading, which is what row zero being "the one value on the card you can
  change" has always meant.
- The import preview still said "nothing here has been applied", which had just stopped being
  true.

And one the tests did tell me, by having encoded the old world as a premise: `verdict.test.ts`
asserted a cost delta of exactly zero between 1× and 8×, commented _"the starter's fleet is
fixed regardless of `trafficFactor`"_. True of every design in the corpus, and precisely what
this phase removes.

---

## 7. What is left

- **`p50` is still overstated 15–73%** by the M/M/1 factor — for the shapes the registry ships.
  It was the only one of the original three left unmoved, and **this phase moved it sideways
  rather than leaving it alone**: `serviceTimeP99Ms` hands the distribution's shape to the user,
  and the queueing approximation's accuracy is a function of that shape. Measured against
  simulation, a flat measured tail (`p99/p50 ≈ 1.5`, the example this phase's own commit message
  uses) **understates the p99 by 35%**, and a wide pair reverses the p50's direction so occupancy
  understates too. Both are the flattering direction. `docs/evidence/scope-p50-reopened.md` has
  the error surface and four options, none of them `scope-solver-opportunities.md` §4's rewrite;
  nothing is built.

  **Measured against production the day after** — 40 million calls from Alibaba's released fleet,
  `docs/evidence/scope-alibaba-traces.md`. Only about a quarter of real services sit in the band
  the approximation covers, and the dominant failure is the WIDE branch rather than the flat one
  this phase's own commit message reasoned from.

- **Absent still means zero for a network hop**, so a design nobody has told models a
  cross-region chain as one rack. That is the absence of a claim rather than a wrong one, and
  it is the right default — but it means the promise about sync chains holds only for a design
  that has been told where its services sit.
- ~~**Nothing draws a network cost on the board.**~~ — **built the same day**, and it went
  through the doctrine rather than around it. `docs/roadmaps/44-the-board-reads-at-every-distance.md`'s rule is that
  _anything worth seeing on an edge already raises a rule_, with `Edge.label` the exception
  that proves it because a name is authored, sparse and never a verdict. `+70ms` passes the
  same test: a cross-region hop is a legitimate design, so nothing should fire on the number.
  What SHOULD fire is a timeout that cannot fit inside it, and that is a rule now —
  `network.timeout-inside-the-round-trip`, an `error` because it is not a matter of degree.

  **Placement took three tries and no test could have caught any of them.** Opposite sides of
  the line first: the offset is across the LINE, so a vertical edge puts the two annotations
  left and right, and two pieces of horizontal text land at the same height. Then one side
  with a fixed offset, which straddles the line for the same reason — a name is many times
  wider than the offset is long. Then clearing the text's full extent, which reads as
  detached and walks the label under a node card.

  It sits ON the line now, with the plate that already existed for text on bare board
  knocking the dashes out behind it. `edgeLabelAnchor` is deleted with its offset: "beside
  rather than on" was argued when the alternative was a 185-unit finding TITLE at the apex,
  and a name beside a cost is not that. Each of the three was found by looking at a board,
  and the last two only because somebody looked and said it was wrong.

  And **`network.cross-zone-sync-call`'s `explain` had gone stale the moment `networkMs`
  shipped.** It said a trust-zone boundary "usually means a network hop this design cannot
  see", which had been true that morning. It names the field now and offers a third repair —
  price the hop — beside the two it already had.

- **A registry rename reaching into the design format** is settled for this case and open in
  general — `CLAUDE.md`'s "registry migration strategy" entry parks the question until a user
  can author a component, and `@4` is the first evidence that the two namespaces are not as
  separate as that entry assumes.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 46 — the three numbers the sizing claim was sequenced behind

**Built 2026-08-31. Closed 2026-08-31.** Full breakdown in `docs/roadmaps/46-the-three-numbers-the-sizing-claim.md`. The entry
above retired "not a sizing tool" and ended with a sequence rather than an announcement;
this is that sequence, built the same day. `Edge.networkMs` prices a hop, `serviceTimeP50Ms`
/ `serviceTimeP99Ms` let a measured tail be stated rather than invented, and `Node.autoscale`
gives the model the mode it was missing.

**Each was a different kind of gap, and only one was a defect.** The network hop was
inexpressible. The measured tail was expressible and discarded — the importer read both
quantiles and threw one away. And `costUnits` being invariant to load was a RIGHT number
under a missing mode: a fixed fleet's bill genuinely does not move, and every node in every
design was a fixed fleet. Fixing the metric would have left the model still answering every
spike by shedding.

**What autoscaling buys is not better numbers.** It is that the tier which cannot grow stops
hiding behind the one that can: `ingest.write-path` at 9.5× grows its gateway ×2→×5 and its
API tier ×6→×23, both comfortable, and the only red figure on the board is the event store on
the one replica it will always have.

**Three format versions in one day, and the machinery nearly cost something.** §8.4 drops a
document's positions when it is migrated, and an optional field makes every older file
migrate — so every file in the world would have lost its `kzkt check` annotations the day an
unrelated field shipped. "A step that moves nothing is not a migration" is the repair, tested
by reference, and it earned itself an hour later when the `@3 → @4` step's first draft
rebuilt unconditionally.

**`provenance` stops being decorative.** Declared since `@1`, written by both importers, read
by nothing — while this ROADMAP called it the mechanism that makes the claim per-figure. A
trace import writes its measured pair now and the inspector marks it, so a design where the
store was measured and the app server guessed says so on its face.

**One shipped scenario reads worse and it is truthful.** `checkout.fan-out` at 16× goes from
86.1% errors to 96.5%, because `orders` had been an accidental load shedder at 160% and
scaling it sends `records` from 76k to 149k offered. Signed off deliberately rather than
tuned away — `docs/roadmaps/46-the-three-numbers-the-sizing-claim.md` §4 has the argument.

**`p50` is the one of the three that did not move**, still overstated 15–73% by the M/M/1
factor, still in the safe direction, still feeding occupancy rather than the timeout rate.
