# Sharding, read against the numbers it produces — 2026-08-31

Started as a question about one rule's wording and ended in `toCapacity`. The route matters,
because each step only became visible once the one before it was measured rather than argued:
a cache with nothing behind it → a component that did not exist → a default that binds → a
capacity formula that hands a hot partition a fraction of a machine.

**Nothing here has been built.** The formula change moves solver numbers and takes a shipped
scenario's lesson with it, which is a sign-off, not a commit.

## 1. Three numbers that were never arguments

`shardCount` is the only capacity number on `storage.nosql` and `storage.search` with neither
`help` text nor a `confidence` tier:

| Component        | `shardCount` default | has `help` | in `confidence` |
| ---------------- | -------------------- | ---------- | --------------- |
| `storage.nosql`  | 4                    | no         | no              |
| `storage.search` | 4                    | no         | no              |
| `storage.vector` | 4                    | yes        | no              |
| `storage.sql`    | — (resolves to 1)    | n/a        | n/a             |

Every other figure on those components — `rpsPerReplica`, `serviceTimeMs`, `costUnits` — carries
a tier and a note saying where it came from. `confidence` covers exactly those three, on all
three components.

**And `shardCount: 1` means two different things.** On `storage.sql` it is a fact about the
component: the summary is "a single-writer relational store", unsharded is what it IS, and the
default cannot be wrong. On `storage.keyvalue` it is a guess about deployment — single Redis and
Redis Cluster are the same product, and only the operator knows which they run. The param's
`help` now says what leaving it at one asserts; the `4`s say nothing at all.

## 2. Raising the default is not the fix, and measuring it is how that was found

The obvious repair for "4 binds at four replicas" is a larger default. `feed.read-path` is the
only shipped design that sets `keySkew` (0.85, against the default 4), and raising the default
destroys it:

```
             1x                1.5x               2x                 4x
shards  4:   97ms/0.0%/13%    100ms/0.0%/19%    103ms/0.0%/25%    120ms/0.0%/51%
shards 16:   98ms/0.0%/49%    134ms/0.0%/74%    247ms/3.8%/99%    258ms/23.4%/197%
shards 64:  243ms/23.2%/195%  245ms/29.8%/293%  247ms/33.1%/391%  258ms/38.1%/782%
```

At 64 it is broken at rest. The scenario is quiet-then-not by design and its whole lesson lives
in that first row.

## 3. The formula gives a hot partition a fraction of a machine

`toCapacity` reads:

```ts
effectiveRps: evenKeyRps / (shardCount * hottestShardShare);
```

which takes **one shard's ceiling as `evenKeyRps / shardCount`** — the fleet's throughput split
evenly among partitions. That is right exactly when the leader bound binds, because there
`evenKeyRps / shardCount` IS `rpsPerReplica`. When there are **more partitions than machines** —
the normal deployment — it is not: it hands the hot partition a slice of the fleet, when a
partition lives on one machine and a hot one gets most of that machine.

The correction takes one shard's ceiling as the machine it lives on:

```ts
const oneShardCeiling = shardCount > 1 ? resolved.rpsPerReplica : nominalRps;
effectiveRps: Math.min(evenKeyRps, oneShardCeiling / hottestShardShare);
```

The `shardCount > 1` guard is load-bearing rather than defensive: an unsharded store's single
"shard" lives on EVERY replica, which is the existing rule that unsharded fleets scale with
replicas by definition. Without it the formula caps a single-shard store at one machine.

Measured against the current one across every regime (`rpsPerReplica` 12000):

| replicas | shards | skew | today | fixed | ratio |
| -------: | -----: | ---: | ----: | ----: | ----: |
|        8 |      4 |    0 | 48000 | 48000 | 1.00× |
|        8 |      4 |  0.7 | 15484 | 15484 | 1.00× |
|        8 |      4 | 0.85 | 13521 | 13521 | 1.00× |
|        8 |     16 |    0 | 96000 | 96000 | 1.00× |
|        8 |     16 |  0.7 |  8348 | 16696 | 2.00× |
|        8 |     64 |  0.7 |  2129 | 17029 | 8.00× |
|        2 |      4 | 0.85 |  6761 | 13521 | 2.00× |

**Identical everywhere the current formula is right**, diverging only where it gives a hot
partition less than one box. The coincidence is the evidence: a replacement that agreed nowhere
would be a different model, and one that agreed everywhere would be a no-op.

## 4. Blast radius: one node in the whole corpus

Every scenario starter, every golden file and all three at-scale fixtures, checked:

```
feed.read-path        posts   r=2 s=4 skew=0.85   6761 -> 13521 (2.00x)  penalty 3.55 -> 1.77
golden/feed.read-path posts   r=2 s=4 skew=0.85   6761 -> 13521 (2.00x)  penalty 3.55 -> 1.77
```

Nothing else moves, because every other datastore sits at `replicas >= shards` where the two
formulas coincide. One node, and it is the one the affected scenario is about.

## 5. What it does to `datastore.hot-partition`

The rule still fires — 1.77 clears its `skewPenalty: { gte: 1.5 }` — but two things about it stop
being true.

**Its threshold was chosen against a number twice as severe**, so it wants re-deriving rather
than assuming.

**Its stated mechanics change.** The rule's own comment says the penalty _"reduces to `1 + keySkew
× (shardCount − 1)`, independent of `replicas` entirely"_, which is exactly right today and is the
basis for its claim that capacity clears `utilisation` but never `skewPenalty`. Under the fix the
penalty becomes `evenKeyRps × hottestShardShare / rpsPerReplica`, which GROWS with replicas.

That is arguably the more truthful reading — add machines a hot partition cannot reach and the
unreachable fraction genuinely grows — but it turns the finding from structural into
worsening-with-scale, and the comment becomes wrong rather than merely dated.

**And the scenario needs re-tuning.** `posts` at double the capacity saturates at roughly double
the traffic, so the hot partition stops biting inside the range the scenario covers. The repair is
one of: raise `keySkew`, drop to one replica, or raise `shardCount` — each teaches a slightly
different lesson, and it is a choice rather than a fit.

## 6. `keySkew` is the right parameterisation. Its label is not.

Asked directly, and the answer is yes. "The worst shard's absolute share" is the
shard-count-independent statement of a hot key, which is the physical thing: sharding harder does
not split one key, so effective capacity should NOT improve with more partitions at fixed skew.
What made it look wrong was §3's formula making the answer depend on `shardCount` in a way the
physics does not. Fix that and `keySkew` becomes tunable without knowing the shard count — the
property it should always have had.

The complaint that survives is the word. The inspector says **"Key skew"**, which reads as _how
uneven_; it means _what share the worst one takes_. The `help` text says "How unevenly traffic
lands across partitions", which is the same misreading written out. It should say the thing the
number does: at 0 every partition takes an equal share, at 0.85 one partition takes about 85% of
everything however many partitions there are.

## 7. The rule I proposed and withdrew

A finding for _"replicas past shard count buy nothing"_ — the leader bound is already computed,
`isLeaderBound` already has a name, and the repair is a number on the node face. Two of the
at-scale fixtures trip it: `posts` and `recent`, both `storage.nosql` at 6 replicas against 4
shards, a third of each fleet unreachable and nothing saying so.

**Withdrawn, and not because it is hard.** A 6-replica 4-shard store may genuinely be four
partitions with some carrying two copies; the model calls two machines idle because `replicas`
cannot say otherwise. The rule would tell somebody to drop replicas when the truthful sentence is
_the model cannot see what those do_ — advice generated by our own limitation and attributed to
their design, which is the overclaim this project exists not to make.

**The cliff being invisible is better than a finding that misattributes it.** Re-ask when
`replicas` can express replicas-per-shard, and not before.

## 8. Still open, and both are the same shape

**`replicas` and `shardCount` do more jobs than they can.** `shardCount` alone gates three
things: the hot-partition denominator, the write-multiplier, and the leader bound. `replicas`
means "machines" and is asked to imply "copies per partition". §7's rule is blocked on this and
so is any honest answer to "what does 6 replicas over 4 shards mean".

~~**The read/write split.**~~ — **built 2026-08-31, and it was smaller than this entry
guessed.** Measured before it was taken: write capacity does not move at ANY combination of
replicas, shards and skew, so it is purely a read-side correction, and it touched 2 of 31
datastores across every shipped design, fixture and golden file — both in the at-scale fixtures,
none in a scenario, none in the parity corpus.

It unified on one quantity. `copiesPerShard = replicas / shardCount` is how many machines hold
each partition; a partition is readable from all of them, and a write is applied to all of them.
So the read ceiling is `copies × rpsPerReplica` and the write multiplier IS `copies` — the same
number read in opposite directions, which is why the `shardCount === 1` special case existed
twice and now exists nowhere. `Capacity.evenKeyRps` went with it: without a leader bound on
reads, what an even key can reach IS the fleet's own total.

**It also found a live defect.** `design/fix.ts` carried a second copy of the capacity formula
and §3's change had not updated it, so the fix resolver and the solver disagreed about capacity —
which is the one thing a resolver must not do, since it searches for a number that clears a
finding the solver raised. Every fixture happened to sit where the two forms agree, so nothing
caught it. It calls `toCapacity` now.

And it produced a better lesson than either formula before it. Replicas relieve a hot partition
only once there are more of them than partitions: on a four-partition store the second, third and
fourth machine do nothing for the hot one, and the eighth is the first that gives it a second
copy. `docs/reference/SCHEMA.md`'s claim for `keySkew` — "makes 'just add replicas' visibly fail" — is true
in the range anyone is in and false past it, and neither earlier formula could say that.

## 9. Sequence, if this is taken

Steps 1–4 are one change and cannot land apart.

1. `toCapacity`, with §3's identity argued in the docstring.
2. Re-derive `feed.read-path` so its lesson survives — **numbers to the gate before they land**.
3. `datastore-hot-partition.yaml`: correct the comment, re-derive the threshold.
4. Re-pin `scenario-solve.test.ts`, the golden file, and the parity header.
5. **Then** the `shardCount` defaults are safe to revisit — the cliff they cause is mostly §3.
6. ~~`help` and `confidence` on `shardCount`; reword `keySkew`'s per §6.~~ — **done
   2026-08-31, and two of its three items did not survive being checked.**

   `confidence` cannot key a sharding field, and that is argued rather than missing:
   `CITED_CAPACITY_FIELDS` covers `rpsPerReplica`, `serviceTimeMs`, `hitRate` and
   `costUnits` on the stated grounds that "structural fields (`sharding`, `shedAbove`)
   describe configuration rather than measured behaviour", and the reverse check would
   REJECT a citation for a field the component does not set at the top level. §1's table
   read the absence as an oversight; it is a decision.

   `keySkew`'s label survived too. `storage.nosql`, `storage.search` and `storage.vector`
   already said "fraction of traffic landing on the hottest shard beyond an even split",
   which is accurate — the vague one was `storage.keyvalue`'s, written in this same
   investigation.

   What was real: `shardCount` had no `help` on `storage.nosql` or `storage.search`, and
   all eight dials say what they bound now — writes, not reads, which is the split's whole
   content. Two promises had also gone stale with it. `nosql`'s keySkew help said "turn
   this up and watch adding replicas stop helping", true only below the shard count; and
   `vector`'s shardCount help said what the dial IS without saying what it bounds.
