# What the solve cache is worth — 2026-09-03

`simulation/cache.ts` says `stats()` is there "for tests and for deciding whether the
capacity is wrong". The tests use it; nobody has made the decision, and nothing in `src/`
reads it. This is that decision's evidence.

It is a small file with one caller, so the useful part turned out not to be the hit rate at
all. It is that **the docblock describes a consumer that no longer exists**, and that the
only sequence able to reach the 64-entry bound is the one sequence the cache cannot help.

## 1. The consumer, as it actually is

One caller: `src/components/canvas/commit-log.tsx`. `createSolveCache` appears nowhere else
outside its own test.

| Claim in the docblock                                                 | What the code does                                                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| "the history timeline does not re-derive an unchanged past"           | there is no timeline; `bottom-panel.tsx:181` says so in passing — _"while that was the Timeline"_ |
| "an eight-point timeline is eight hits and one real solve"            | the commit log solves **two** designs, the selected commit and its parent                         |
| "It buys the EDIT path"                                               | an edit does not reach this component; a COMMIT does, and re-reads the log                        |
| "a solve costs ~0.14 ms at 6 nodes, ~0.36 ms at 13 and ~1.7 ms at 31" | still the right order; measured again in §4 after Phase 46's perf pass                            |

The rest of it holds exactly: purity is what makes a hit and a miss the same answer, and the
traffic slider is a guaranteed miss because `trafficFactor` is in the key. §5 is what that
second half costs, which the file predicted and did not price.

**One cache per mount, and the panel unmounts more than the comment implies.**
`bottom-panel.tsx:243` renders `active?.panel` and only when `!isCollapsed`, so switching to
Issues, or collapsing the panel, discards the cache. Measured in the running app on
`three-tier-comparison` — select a commit, switch to Issues, switch back:

```
before   { solves: 2, memoRuns: 4 }  { hits: 1, misses: 1, size: 1 }
after    { solves: 0, memoRuns: 2 }  { hits: 0, misses: 0, size: 0 }
```

The `memoRuns: 4` and the 1 hit are React's StrictMode double-invoking `useMemo` in dev, not
production behaviour — the cache absorbing React's second call is a real effect and a dev-only
one. In production a root commit is one solve and a commit with a parent is two.

## 2. Hit rate, by what somebody actually does

`checkout.fan-out` seeded from the corpus, then 24 commits each changing one node's replicas,
newest first — the shape a log has. A click is `solve(commit)` then `solve(parent)`, which is
the memo. Fresh cache per row.

| sequence                                 | calls | cap 1 | cap 4 | cap 16 | cap 64 | unbounded |
| ---------------------------------------- | ----- | ----- | ----- | ------ | ------ | --------- |
| walk down the log, one click per commit  | 49    | 49%   | 49%   | 49%    | 49%    | 49%       |
| walk down, then back up                  | 98    | 26%   | 53%   | 65%    | 75%    | 75%       |
| open and close the same commit ten times | 20    | 0%    | 90%   | 90%    | 90%    | 90%       |
| forty selections at random               | 80    | 1%    | 13%   | 49%    | 69%    | 69%       |
| sixty traffic steps, one commit expanded | 122   | 0%    | 2%    | 2%     | 2%     | 2%        |
| that drag, then a walk down the log      | 171   | 14%   | 15%   | 15%    | 15%    | 16%       |

**The dominant row needs a capacity of one.** Walking down the log is 49% at every capacity
including 1, because it is structural rather than cached: the parent solved for commit N is
the design of commit N−1, which is the next thing asked for. One hit and one miss per click,
forever, on a log of any length.

Everything the capacity buys is in the other rows — going back up, and returning to a commit
already seen.

## 3. Where 64 actually binds

Same walk-down-then-up, at log lengths, with every commit a distinct design:

| commits | cap 8 | cap 16 | cap 32 | cap 64 | unbounded |
| ------- | ----- | ------ | ------ | ------ | --------- |
| 8       | 71%   | 74%    | 74%    | 74%    | 74%       |
| 24      | 57%   | 65%    | 74%    | 74%    | 74%       |
| 64      | 53%   | 56%    | 62%    | 74%    | 75%       |
| 120     | 51%   | 53%    | 56%    | 63%    | 75%       |
| 250     | 51%   | 51%    | 53%    | 56%    | 75%       |

64 is indistinguishable from unbounded up to a 32-commit log and holds most of the value to 64. Below that, a capacity of 16 costs nothing until the log passes 16 commits.

**But the cache dies on a tab switch (§1), so what a session accumulates is what one visit to
the History tab asks — the commits clicked, at the traffic factor in force.** Nothing measured
here reaches 64 by clicking.

## 4. What a hit saves, and what an entry costs

| design                      | one miss | one result, as JSON | a full 64 retained |
| --------------------------- | -------- | ------------------- | ------------------ |
| `checkout.fan-out`, 8 nodes | 0.41ms   | 10.6KB              | 1.09MB             |
| `tree(51)`                  | 2.13ms   | 75KB                | 7.8MB              |
| `tree(251)`                 | 10.88ms  | 367KB               | 38.8MB             |

Retained heap, measured with `--expose-gc` around a warmed, filled cache. Roughly 19–21KB per
entry at 8 nodes, holding steady as the count grows, which is `NodeState.trace` carrying an
equation and its terms per node exactly as the file says.

**The bound is on COUNT, so both columns scale with the design and the ratio between them does
not.** A hit is worth 27× more on an imported design than a corpus one, and so is the memory a
full cache holds — 38.8MB in a tab that also has a Pixi renderer, a LightningFS over IndexedDB
and two Web Workers with heaps of their own.

## 5. The one sequence that reaches the bound is the one with nothing to gain

The traffic slider is a guaranteed miss, which `cache.ts` states. What it does not state is
that the misses are RETAINED, and that they evict what is worth keeping.

Rows five and six of §2 are that measured. Sixty traffic steps with a commit expanded stores
up to 120 answers at 120 traffic factors nobody returns to; the walk down the log that follows
then performs at capacity 2, because everything else has been evicted. `cap 64` and `cap 2`
save the same 12ms on that sequence.

Confirmed in the running app, one drag of the slider with a commit expanded:

```
{ solves: 10, memoRuns: 10 }   { hits: +5, misses: +5, size: 6 }
```

Five distinct traffic factors from one synthetic drag — a real pointer drag produces many more
— each adding an entry, none of them ever asked for again. (The five hits are StrictMode again.)

So the capacity's only measured effect today is **how many dead answers a drag may retain**:
1MB on a corpus design, 39MB on an imported one, until the tab is switched.

## 6. What follows

Ranked, with what each is worth.

| #   | change                                                                                      | size | worth                                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Correct the docblock: the consumer is the commit log, two designs per click, not a timeline | XS   | It describes code that was deleted at Phase 38.5. Nothing else in the file is wrong.                                                                                        |
| 2   | Lower `DEFAULT_CAPACITY` from 64                                                            | XS   | **Declined — see below.** It quarters what a drag retains, and costs hit rate exactly where an entry is worth most.                                                         |
| 3   | Give `stats()` a reader, or narrow its docstring                                            | XS   | Its stated purpose is now served; it is test-only, and a claim about the app that the app never makes.                                                                      |
| 4   | Drop entries whose `trafficFactor` is not the current one                                   | S    | The principled version of 2 — it is the traffic factor, not the count, that makes an entry dead. Needs the caller, which is the only thing that knows which factor is live. |
| 5   | Bound by size rather than count                                                             | M    | The honest bound, since an entry's cost is a function of the design. Nothing measured needs it while §1 holds.                                                              |

**1 and 3, and the number stays at 64.** Lowering it was the obvious tidy-up, and the table
above argues against it: 16 is indistinguishable from 64 up to a 16-commit log and then costs
nine points (74% → 65% at 24 commits), while the memory it would save is only ever large on a
big imported design — which is the same design where a hit is worth 10.88ms instead of 0.41ms.
It would take the hit rate away in the one place the cache pays for itself, to bound a
retention a tab switch already reclaims. Nothing here says 64 is wrong. What was wrong was a
docblock claiming it was sized for something that no longer exists.

4 and 5 are the changes that fit the finding, and neither is worth building against a cost this
size: the whole cache saves 0.4ms per click on a corpus design, and the whole risk is a
megabyte a tab switch takes back. It is the imported-design column that is worth watching, and
nothing measured here says anybody has one open with the History tab in front of them.

## 7. What this did not measure

- **A real log.** The longest history in this browser is one commit. §2 and §3 replay a
  generated one; the CLICKING is modelled from the code rather than observed, though §1 and §5
  confirm the per-click and per-step solve counts in the running app.
- **Whether anyone drags the slider with the History tab open.** It is possible — the panel and
  the slider are visible together — and it is the whole of §5. Nothing says how often.
- **The four other main-thread `solve()` callers.** The conflict dialog, blast radius and the
  fix search do not use this cache, and were left on the main thread deliberately at Phase 46
  (`scope-solver-performance.md`). Whether any of them wants one is a separate question.
