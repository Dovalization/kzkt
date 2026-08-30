# The solver's ten opportunities, scoped

_Investigated 2026-08-30. Evidence, not decisions._

The audit of `packages/kzkt/src/simulation` (17 modules, 4,971 lines) left ten improvement
opportunities, ranked by argument rather than by reading the code they would touch. This is the
reading. It changed the ranking twice, and one of those is not an improvement at all — it is a
live defect that the audit's own framing walked past.

## 0. The two findings that reordered the list

### `retry.budget` is declared, persisted, documented as the fix — and read by nothing

`design.ts:82`:

```ts
/** Retry budget as a fraction of base load — the actual fix for storms. */
budget: z.number().optional(),
```

`retry-storm.yaml`, the `explain` paragraph a user is shown when the tool finds a storm, ends:

> Adding replicas can fix it and so can a timeout, but **the thing that actually bounds it is a
> retry budget.**

The only reader of the field is `design/format/document.ts:206`, which round-trips it to disk.
No solver code reads it, no rule matches on it, no inspector control sets it. **So the tool
names the real fix, the schema has the field for it, the file format preserves it, and setting
it does nothing to any number.**

This is the failure `CLAUDE.md` already records three times in different clothes — a bound
nothing enforces reading as a promise, `breakerOpen` hardcoded `false` reading as implemented,
`push.ts` that could not push. It is found the same way each time: reading the product's own
words against the code. It also means what the audit filed as **O6 — a caller deadline, needs a
schema discussion** is two things, and the first needs no schema decision at all because the
decision was made at Phase 0.

### `queueingFactor` has a second consumer, and it is the fix resolver

`design/fix.ts:383` replays the walk's congestion arithmetic — `queueingFactor`, the drain cap,
and `exceedance` — to prove a candidate replica count clears a timeout threshold:

```ts
const congestion = queueingFactor(servedRps / effectiveRps);
const drainMs = ((resolved.queueDepth * replicas) / effectiveRps) * 1000;
const nodeP99 = Math.min(
  resolved.serviceTimeMs.p99 * congestion,
  resolved.serviceTimeMs.p99 + drainMs,
);
```

Its own comment says so: _"`walkNode`'s own congestion multiplier and bounded-queue drain cap
(`graph.ts`), replayed for a candidate."_ Two rules resolve fixes through this path
(`retry-without-timeout`, `sync-no-timeout-into-saturated`, plus `breaker-would-trip` on
`to.replicas`), and `tests/resolve-fix.test.ts` is 925 lines.

**So O3 and O5 both touch two places, not one.** A congestion change applied only in `graph.ts`
makes `resolveFix` prove a number the solver then disagrees with — which is worse than either
value being wrong, because the fix button's whole claim is that it proved its answer. Neither
opportunity is harder than the audit said; both are wider.

## 1. The ranking, after reading the code

| #      | Opp | What                           | Engine change | Numbers move | Effort | Files                                        |
| ------ | --- | ------------------------------ | ------------- | ------------ | ------ | -------------------------------------------- |
| **1**  | O7  | Queue-drain finding            | **none (v1)** | no           | XS     | one `.yaml`                                  |
| **2**  | O6a | Honour `retry.budget`          | yes           | only if set  | S      | `edge.ts`, inspector                         |
| **3**  | O2  | Latency into the fixed point   | yes           | yes ↑        | M      | `graph.ts`, `solve.ts`                       |
| **4**  | O8  | Publish what is computed       | no            | no           | S      | `output.ts`, `edge.ts`, panels               |
| **5**  | O1  | Mixture quantiles              | yes           | yes          | M      | `graph.ts`, `edge.ts`                        |
| **6**  | O4  | Retried-call tails             | yes           | yes ↑        | M      | `edge.ts`                                    |
| **7**  | O5  | Fleet-aware queueing           | yes           | yes ↓        | S      | `node.ts`, **`fix.ts`**                      |
| **8**  | O3  | Tail widening under load       | yes           | yes ↑        | S–M    | `node.ts`, **`fix.ts`** — _derivation first_ |
| **9**  | O9  | Priority shedding              | yes           | yes          | M      | `graph.ts`, schema                           |
| **10** | O10 | Decline again                  | none          | no           | —      | done, `docs` only                            |
| —      | O6b | A time deadline (`deadlineMs`) | yes           | only if set  | M      | schema — **stays a discussion**              |

## 2. Each one, against the code

### O7 — the queue-drain finding. **v1 is a YAML file and nothing else.**

The audit called this "no physics change, possibly one derived reading". The reading says v1
needs neither. `EdgePredicate` carries `from` and `to` as full `NodePredicate`s
(`registry/rule.ts`), so the question _"is this queue's consumer failing to keep up"_ is already
expressible:

```yaml
match:
  kind: edge
  where:
    edge:
      from: { node: { archetype: queue } }
      to: { node: { status: [saturated, shedding] } }
```

Zero engine change, zero moved numbers, no sign-off — a registry addition, which is the cheapest
kind of change this project has. The corpus can exercise it: `checkout-fanout.yaml:62` has a
`queue.broker` with a consumer behind it, and `ingest-write-path.yaml:59` a `stream.log`.

A v2 with a real ratio — inflow against the consumer's drain capacity, so the finding can say
_at what rung_ — needs a derived `NodeState` field and a `NodePredicate` clause to match it.
Worth doing after v1 proves the finding earns its place, not before.

**The one thing to check before writing it:** whether a saturated consumer is a good enough
proxy for a growing backlog. It is not exactly the same claim — a consumer can be saturated and
still draining if the queue's inflow is below its ceiling — so the rule's copy has to say what it
actually observed rather than overclaim a backlog it did not measure.

### O6a — honour `retry.budget`. **The field exists; the wiring does not.**

The canonical formulation (Google SRE's) is a rate cap: retries may not exceed some fraction of
base traffic, fleet-wide, so a failing dependency cannot be retried into the ground. The
declared field's own comment already says exactly that — _"as a fraction of base load"_.

Where it lands: `attemptMultiplier(failureRate, attempts)` in `edge.ts:64` is the one function
that turns failure into load, and `edgeAttempts` (`edge.ts:413`) is the one that reads the
policy. A budget caps the multiplier:

```
multiplier = min( (1 − p^N)/(1 − p),  1 + budget )
```

so `budget: 0.1` means "attempts may add at most 10% on top of base load", which is what the
fraction means. Absence leaves today's behaviour exactly — the same shape every optional field
in this schema has.

Three things that make this the cheapest high-value item after O7:

- **No settled number moves** until somebody sets a budget. Nothing in the corpus does today, so
  `solver-parity.test.ts` and `scenario-solve.test.ts` are untouched by construction.
- **`edgeWaitMs` gets it for free.** It already calls `attemptMultiplier`, so capping there caps
  the latency charge and the load charge with one change — the same "one series feeds both"
  property the module doc argues for.
- **It closes the loop on the tool's own advice.** `retry-storm`'s `explain` recommends a retry
  budget; today a user who follows that advice sees no change. That is the shape of defect the
  arrowhead entry in `CLAUDE.md` is about.

**What needs deciding, and it is small:** whether the cap is per edge (what the field's position
implies) or fleet-wide per target (what the SRE practice means). Per edge is what the schema can
express today and is the honest v1; the difference only shows on a target with several callers.

### O2 — latency into the fixed point

The guard is `graph.ts:326`: on re-entry, return the node's own latency with `downstreamMs: 0`
and flag `wasTruncatedByCycleGuard`. That flag propagates up (`graph.ts:448`), suppresses the
memo (`graph.ts:462`), collects into `truncatedCycleNodeIds` (`graph.ts:521`) and fires
`solve.sync-cycle-latency-truncated` (`solve.ts:388`).

The change: carry last round's `latencyByNodeSegment` into `RoundWalk` and seed re-entry from it
instead of truncating. The plumbing is small — `resolveRoundFacts` already returns exactly that
table, and `advanceRound` already holds it — but the round becomes stateful in a second
quantity, which is the part to design rather than type.

**What the parity suite can prove before any argument about numbers:** an acyclic design must
come out bit-identical, because the guard never fires on one. That is mechanically checkable
against all of `solver-parity.test.ts` and the whole corpus — the registry has no cyclic starter.

**Existing coverage of the case, and it is thin.** `solve.test.ts:820` and
`rule-findings-pipeline.test.ts:199` assert the finding fires; `solve.test.ts:824` asserts a
ceiling-less loop gives up rather than hanging. Nothing pins a cyclic design's latency VALUE,
which is both why this is safe to change and why it needs new tests written before the change,
not after.

**The convergence question is genuinely open** and should not be hand-waved: latency feedback
runs through `edgeTimeoutRate` → `attemptMultiplier` → load → utilisation → congestion → latency,
which is monotone but not obviously contractive. The drain plateau (`graph.ts:313`) bounds it
from above for any node declaring a `queueDepth`, and an undeclared queue resolves to `Infinity`
— so the bound that makes this safe is exactly the one most components do not state. Either the
existing damping generalises or the finding changes from "this is a floor" to "this cycle's
latency diverges", and the second is still strictly more honest than today.

### O8 — publish what is already computed

Two gaps, both plumbing:

- `EdgeSegmentLoad.waitMs` (`edge.ts:527`) holds a per-segment, per-track wait and
  `toEdgeState` collapses it to the worst segment. `EdgeState.bySegment` (`output.ts`) carries
  `attemptedRps`, `baseRps` and `timeoutRate` but not `waitMs`. The type's own docstring names
  the cost: an edge where writes time out and reads sail through has one blended number.
- A shedding node's `latencyMs` covers two populations. `toNodeState` says so in a comment —
  _"splitting them needs a second latency field, and nothing reads one yet"_ — and `servedFraction`
  already knows the split.

Both are additive optional fields. No settled number moves; the panels grow a row.

### O1 — mixture quantiles

Two sites, and they must move together: `graph.ts:396` (`waitOn`'s filter) and `edge.ts:663`
(`criticalEdges`'s candidate filter). The comment on the second exists to say it mirrors the
first line for line — if only one gains a smooth weighting, the board marks a critical edge the
walk did not use.

The cheap v1 the audit proposed — weight a child's wait by a smooth function of reach rather
than gating it — is expressible entirely inside those two filters and needs no root-finder.
The full mixture inversion needs a bisection helper and a decision about max-of-mixtures that
the cheap version does not.

**Blast radius is the largest of any item here.** Every design with a cache or a `share` has
children near a gate, so `solve.test.ts` (1,769 lines), `scenario-solve.test.ts` and
`solver-parity.test.ts` all move. Worth landing alone.

### O4 — retried-call tails

One function: `edgeWaitMs` (`edge.ts:487`). Its own docstring already contains the case for the
change and the excuse that expired — _"still first-order, and still not a p99: the p99 of a
retried call is a convolution of quantiles, and this has one quantile and no distribution."_ It
has a distribution now; `toSigma`/`toMean` are in the same file.

Parity constraint, checkable first: at `attempts: 1` the multiplier is exactly 1 and the result
must be `targetLatencyMs` term for term. The corpus has retries on few edges, so the moved set
should be small and attributable.

Note the interaction: `edgeWaitMs` is called from both the walk (`graph.ts:400`) and the edge
reading (`edge.ts:562`), which the code deliberately keeps calling the same functions in the
same order so the reconstruction stays exact. A change here must preserve that.

### O5 — fleet-aware queueing, and O3 — tail widening

Both change `queueingFactor` (`node.ts:404`) and therefore both must change `fix.ts:383` in the
same commit — see §0. `node.replicas` is available at both call sites
(`graph.ts:301` holds the `DesignIndexEntry`; `fix.ts`'s `clearsAt` takes replicas as a
parameter), so neither needs new plumbing to get the input.

**O3 needs a derivation before it needs code, and it is the cheapest task on this page.** The
current code calls the M/M/1 stretch exact, and for an exponential sojourn time it is: every
quantile scales by `1/(1−ρ)`. The question is whether that stays true when the service base is
log-normal rather than exponential — i.e. whether the fitted σ should grow with ρ. An hour of
maths either promotes this to the top of the list or closes it with a documented reason, and it
is the only item here whose ANSWER is unknown rather than its cost.

### O9 — priority shedding

`servedFraction` (`graph.ts:138`) returns one fraction applied to every segment uniformly at
`servedRates` (`graph.ts:171`). A priority version returns a per-segment vector.

Two reasons this stays last among the buildable items, both already named in the audit and both
confirmed by the code. It is the first **policy** input — every other input describes what a
component is, this describes what it prefers. And proportional shedding is half of the model's
only non-monotonicity: the `SettleState` docstring (`graph.ts:695`) names _"per-segment
`fanout`/`share`/`carries` combined with proportional shedding"_ as the single reason damping
exists at all. Changing that mechanism means re-examining whether α still converges, which is a
larger question than the feature.

### O10 — decline again

No code. Already carries its reopening trigger as of this audit.

### O6b — a time deadline

Genuinely new schema, and it stays a discussion. Worth separating from O6a rather than bundling:
a rate budget and a time deadline are different mechanisms with different failure modes, and
O6a needs no decision while this one does. Re-ask once `retry.budget` is honoured and somebody
still wants a wall-clock cap.

## 3. What this suggests about sequence

Nothing here is a decision. But the reading supports one ordering the argument alone did not:

**The two cheapest items are also the two that close gaps between what the product SAYS and what
it does.** O7 lets the tool state a fact about async paths it already knows and never says; O6a
makes the fix its own marquee finding recommends actually do something. Neither moves a settled
number, so neither needs the sign-off cycle, and both are the kind of defect this project has
learned it only finds by reading its own output rather than its tests — `docs/MILESTONE-40.md`,
_"a unit test checks that a value is passed through faithfully; it never asks whether the value
is worth passing."_

Then O2, which is the honest physics work, with its identity constraint proved first.

Then the O3 derivation, whose answer reorders everything below it.
