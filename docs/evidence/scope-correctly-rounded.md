# Correctly rounded `exp`, `log` and `pow`

**Date:** 2026-12-08. **Status:** `exp`, `log` and `pow` are built and wired (§6). The product
owner signed off the figure moves on 2026-12-08. The cost is 21%
where every edge of a large design retries, and −3% to +9% on the corpus (§6.4).

`MODEL.md` §8, item 29, decided on correctly rounded `exp`, `log` and `pow`, so that each engine
gives the same bits. The product owner then chose a design of our own by Ziv's method, and not a
port. The limit was 10% of a retried solve: above it, the work stops for a decision.

## 1. What is built

`packages/kzkt/src/simulation/solver/correctly-rounded.ts` exports `exp`, `log` and `pow`. Nothing in
the solver calls them. They use only the four basic operations, which each engine rounds exactly.

- **The fast path** computes the result as a pair of doubles, to about 2^-75 relative. Then it makes the rounding test of Ziv's method. If each value inside a margin of 2^-70 rounds to the same double, that double is the result.
- **The exact path** runs when the test fails. It computes the result in `BigInt` fixed point at
  192 bits after the point, and doubles the bits until the rounding is certain. `exp(x)` for
  `x ≠ 0` and `log(x)` for `x ≠ 1` are never halfway between two doubles, so the loop ends.
- **The tables** come from `testbeds/correctly-rounded/constants.py`, in decimal arithmetic at 80
  digits. The generated file is `correctly-rounded-tables.ts`.

The fast paths first returned a new array for each pair. The allocation cost more than the
arithmetic, and one shared object for the pair made `exp` 2.4 times faster.

## 2. How it is tested

`tests/simulation/correctly-rounded.test.ts` has three checks for each function.

1. **1,757 cases against decimal arithmetic.** `testbeds/correctly-rounded/cases.py` computes each
   result at 60 and at 120 digits, and stops if the two round differently. None did. The cases
   cover seven bands for each function: near zero, near overflow, subnormal results, inputs near
   1, subnormal inputs, and the table boundaries.
2. **The same cases on the exact path alone**, so that the fast path cannot hide an error in it.
3. **20,000 seeded inputs, against the exact path.** An error near 2^-62 in a fast path changes
   about one result in a thousand. The 1,757 cases did not find such an error, which a mutation
   showed. This check found it.

A sweep of one million inputs ran in Chromium 151, whose `Math.exp` and `Math.log` are correctly
rounded. No result differed. Node 24.8 runs fdlibm. For the first 200,000 inputs of the same sweep, 8.4% of its `exp` results and 1.1% of its `log` results differed. When the functions are wired, figures move by
that proportion of calls, in the last bit.

## 3. The cost

Apple M3, Node 24.8, the mean of one call over 4,096 inputs:

| Function | Built in | Correctly rounded | Exact path alone |
| -------- | -------: | ----------------: | ---------------: |
| `exp`    |   6.1 ns |           34.2 ns |           6.1 µs |
| `log`    |  10.9 ns |          127.1 ns |           7.5 µs |
| `pow`    |  16.6 ns |          187.8 ns |                — |

The exact path is rare. In the sweep, `exp` never used it, and `log` used it for 592 inputs in a million. That adds about 4 ns to the mean of `log`.

A solve of the retried tree at 251 nodes calls `exp` 33,439 times and `log` 35,013 times. The
correctly rounded functions add about 4.7 ms to a solve of 12 to 16 ms. **That is 30% to 40%,
against the limit of 10%.** The tree with full thread pools calls each function 11,431 times, and
they add about 1.6 ms to 36 ms, which is 4%.

**What a cheaper design is.** Published correctly rounded libraries add a first stage in plain
doubles. It has a wider error bound, near 2^-63, and its own rounding test. The stage with pairs
then runs only when that test fails, which is rare. `log` gains the most, because its fast path
makes about twelve operations on pairs. Nobody measured that design here.

The limit allows about 23 ns more for each call, on the mean of the two functions.

## 4. The decision

**Accepted on 2026-12-08.** The product owner judged the limit against real designs, which pay about nothing. The bench, where every edge retries, does not set it. A faster correctly rounded implementation gives the same bits by definition. So the cheaper first stage of §3 can replace the fast paths at any time. That change moves no figure. The evidence follows.

**The cost depends on the share of retried edges.** Each retried edge inverts a mixture, and that
search makes most of the calls. On the retried tree at 251 nodes, every edge is retried:

| Traffic | Calls in one solve | Added cost of the correctly rounded functions |
| ------- | -----------------: | --------------------------------------------: |
| 1×      |             68,954 |                         4.8 ms of 16 ms (30%) |
| 4×      |            804,382 |                         60 ms of 138 ms (43%) |

On the scenarios of the corpus, a solve makes 27 to 253 calls. With the correctly rounded functions
a solve changes by −10% to +16%, which is inside the noise of solves of 17 to 836 µs.

**The repeated arguments are mostly from the bench tree, and they are not a remedy.** The retried
tree makes only 3,983 distinct calls at 1×, and 61,436 at 4×. But the tree has only two components. Each node has the same replicas and each edge the same retry, so many edges make the same calls. The
corpus scenarios repeat an argument 1.6 to 7 times, from the rounds of the fixed point. A
computation at the source would mostly make the bench faster, and not a real design. An earlier
version of this section, on the same day, gave the repeats as a remedy.

`testbeds/correctly-rounded/callers.ts` counts the calls by caller.

## 5. `pow`

`pow` needs three things that `exp` and `log` do not. The design came first, on the same day, and
the code follows it except where this section says so.

### 5.1 The fast path needs a wider margin

`pow(x, y)` is `exp(y · log x)`. An error in `log x` grows by the factor `|y · log x|`. That factor can be as large as 745 before the result overflows. The fast `log` of §1 errs by about 2^-80 relative, at worst where `x` is near 1. So `y · log x` errs by about 2^-70.3. The design asked for a more
accurate `log`. The code keeps the same `log` and claims a wider margin, 2^-66, instead. The fast
path then decides about 99.95% of inputs. `y · log x` is a pair, and `exp` takes a pair as its input.

### 5.2 Exact and midpoint cases

A midpoint is a value halfway between two adjacent doubles. If `x^y` is a midpoint, each
approximation of it can fall on either side, and the exact path never decides. An exact case,
where `x^y` is a double, does not stop the exact path: each approximation rounds to that double.

Write `x = m · 2^e`, with `m` an odd integer. The cases below come from the bit length of the
result. They agree with the bounds of Lauter and Lefèvre (IEEE Transactions on Computers, 2009).
Nobody has checked them against the paper yet.

| Case                                     | When `x^y` can be exact or a midpoint                                    |
| ---------------------------------------- | ------------------------------------------------------------------------ |
| `m = 1`, `x` a power of two              | `e · y` is an integer. `2^-1075` is the one midpoint, and it rounds to 0 |
| `y` a positive integer, `m ≥ 3`          | `y ≤ 34`, because `3^35` has more than 54 bits                           |
| `y = n / 2^k`, `n` odd, `k ≥ 1`, `m ≥ 3` | `k ≤ 5`, `2^k` divides `e`, and `m` is a perfect `2^k`th power           |
| `y` negative, `m ≥ 3`                    | never, because `1 / m^n` is not a binary fraction                        |

**The test**, `exactOrMidpointPower`. For a power of two, it computes `e · y` in `BigInt` and keeps
it only if it is an integer. Otherwise, if `y · 32` is an integer and `0 < y ≤ 34`, it takes the
exact `2^k`th root of `m`. If the root is exact and its power has 54 bits or fewer, the test computes
`x^y` exactly and rounds it once. That rounding is the one of §1, so a subnormal result is rounded
once, to the subnormal grid. If the root is not exact, `x^y` is irrational, so it is not a midpoint.

The test runs only after the fast path fails its rounding test, so the fast path does not pay for
it.

### 5.3 The exact path has a limit, but not a known bound

Exhaustive searches found the hardest cases of `exp` and `log` for each double. These need far fewer bits than the 192 of the first precision. No search like that is possible for `pow`, because it has two inputs. So nobody knows how many bits its hardest case needs. The design said
that the precisions must continue without a limit. The code stops at 24,576 bits with an error. A series at much higher precision runs for hours, which is worse than an error. A midpoint
sent to the exact path alone reaches that error in 361 ms.

The first version of the exact path summed each series by recursion. At high precision a series has
thousands of terms, and the call stack overflowed before the error. The series are loops now.

### 5.4 The special values follow ECMAScript, not C

`**` in ECMAScript differs from `pow` in C. `1 ** NaN` is `NaN`, where C gives 1. `(-1) ** Infinity`
is `NaN`, where C gives 1. A negative `x` with an integer `y` takes its sign from the parity of `y`,
and each `|y|` of 2^53 or more is even. The tests compare 29 special inputs with `**`.

The special values cost as much as the power. The first version tested them on each call, and took
365 ns. Now the common case goes straight to the power, at 188 ns. That case is a positive `x` that is not 1, with a finite `y` that is not 0.

### 5.5 How it is tested

`tests/simulation/correctly-rounded.test.ts` holds `pow` to 2,019 cases from `cases.py`. A case with an integer
`y` is an exact fraction, rounded once. The cases include 19 exact and midpoint powers, among them
`134217727^2`, `3^34`, `10^23`, `0.5^1075` and `(-2)^-1075`, which rounds to `-0`. The exact path
alone matches each case that it decides, and the fast path matches the exact path on 20,000 more
inputs. Two mutations failed the tests: a `log` without its low half, and a margin of 2^-90.

`testbeds/correctly-rounded/pow-sweep.ts` compares 300,000 inputs in five bands, near overflow,
near underflow and near 1 included. None differed. In the band of the solver's own shapes,
`q^(1/n)` and `p^k`, 14% of inputs were exact or midpoints.

### 5.6 Outside the solver

The import of OpenTelemetry traces calls `Math.log` and `Math.log1p`
(`design/otel-import/observed.ts`). An import in the CLI and one in a browser can then write
different values into a design. That is outside item 29, which is about the solver.

## 6. The wiring

The branch replaces each `Math.exp`, `Math.log` and `**` in the solver with the correctly rounded function. A lint rule forbids the built-in functions in `packages/kzkt/src/simulation/`. The
rule names each engine-dependent function of `Math`, so a new one needs a correctly rounded version
first. `pnpm check:engines` then finds no difference in Chromium, WebKit or Firefox, on 75 inputs.

### 6.1 The figures that move

The snapshot of `scripts/same-figures/snapshot.ts` holds 195 outputs. Against `main`:

| Measure                                    |      Value |
| ------------------------------------------ | ---------: |
| Numbers that move                          |     55,335 |
| Moves above 10⁻¹⁵, relative                |      1,749 |
| Moves above 10⁻⁹, relative                 |         36 |
| Largest move, relative                     | 2.0 × 10⁻⁹ |
| Statuses, strings and shapes that change   |          0 |
| Breaking points and recovery figures moved |          0 |

Only `checkout.fan-out` and the retried bench trees move. The other five scenarios and the plain
and full-pool trees give the same bits as before. Inside the ladders, eight utilisations move, by
at most 2 × 10⁻¹⁴.

### 6.2 One test found a difference between engines on `main`

`tests/simulation/edge.test.ts` asks for the median wait behind a `shed` fallback, on a target whose p50 and
p99 are equal. The answer is 0, because half the callers fail fast. With the correctly rounded
functions the solver gave 200 ms.

The cause is already on the main branch. A pair with equal quantiles has no spread. For such a pair, `attemptMoments` computed the variance as the mean square less the square of the mean. The true value is zero, but the subtraction leaves a rounding remainder.
With the last bits of fdlibm the remainder is 0, so the mixture is a staircase and the search finds 0. With correctly rounded bits the remainder is 2^-52 of the mean squared. That makes a component with a σ of 1.5 × 10⁻⁸. The Newton search stops on that component, at 200 ms, where it should not. Chromium's `Math.exp` and
`Math.log` are correctly rounded, so `main` gives 200 ms in Chromium and 0 in Node.

The branch makes an attempt on a zero-width pair a constant, `min(p50, cap)`, with no variance. That
moves no number in the snapshot.

**What was still open.** _(Repaired on 2026-12-25: the search now asks for a small residual as well as a small step. MODEL.md §8 item 59.)_ The search accepted a small Newton step as converged, even where the residual was not small. The search relies on a CDF that rises wherever a component is
continuous. Suppose that a real narrow component sits beside a point mass, and the level asked for falls on the tread of that mass. Then the search stopped at the wrong edge of the tread. No design in the corpus has one.

### 6.3 The cost, with `pow`

§3 and §4 counted `exp` and `log` only. The solver also calls `pow`, and the correctly rounded `pow`
costs 188 ns where `**` costs 17 ns. The median of seven runs, on the same machine as §3:

| Design                      |    `main` |    Branch |      Change |
| --------------------------- | --------: | --------: | ----------: |
| Corpus scenarios, 1× and 4× | 19–829 µs | 19–864 µs | −5% to +22% |
| `checkout.fan-out`, 4×      |    236 µs |    289 µs |        +22% |
| Plain tree, 251 nodes       |    4.7 ms |    5.5 ms |        +16% |
| Retried tree, 251 nodes     |   12.3 ms |   22.0 ms |        +79% |
| Full-pool tree, 251 nodes   |   33.2 ms |   40.8 ms |        +23% |

So the corpus does not pay "about nothing", as §4 says. That figure left out `pow`.

### 6.4 Two cheaper routes, and the cost now

**Where the calls are.** One solve of the retried tree at 251 nodes calls `exp` 33,439 times, `log`
35,016 times and `pow` 23,847 times. Almost every `pow` call has a whole exponent: an attempt
count, a fan-out, or 1. The quantile of the fitted pair calls `pow` 18 times in a solve of the
whole corpus, so a change there gains nothing.

**A whole-number route for `pow`.** An exponent of 1 returns the base. An exponent of 2 is one
multiplication, which is correctly rounded already. An exponent from 3 to 1024 squares the base in
pairs and applies the rounding test with a claim of 2^-80. Where the test cannot decide, the
general route runs, so an exact midpoint still goes to the exact cases. A power of 3 costs 21 ns
and a power of 20 costs 41 ns, where `**` costs 7 ns.

**A first stage for `log`.** The fast path of `log` is worked to 2^-75 or better, because `pow` multiplies
its error by up to 745. `log` alone does not need that. The first stage keeps `u` and `u²` as
exact pairs, computes the rest of the series in plain doubles, and claims 2^-60. It cannot decide
1.1% of inputs, and those go to the fast path of §1. `log` costs 32 ns where it cost 133 ns.

| Check of the first stage                               |         Result |
| ------------------------------------------------------ | -------------: |
| Inputs, in five ranges, subnormal and near 1 included  |      4,000,000 |
| Decided results that differ from the paths behind it   |              0 |
| The same, with the claim tightened to 2^-74            |              0 |
| Mutation: the low half of `u` removed                  | the tests fail |
| Mutation: the product of the two halves of `u` removed | the tests pass |

The second mutation changes the result by at most 2^-62, which is below the claim. No test of
results can see it. The term stays, because it is correct and costs one multiplication.

Both routes return the same bits as before: the snapshot of §6.1 does not change, and
`pnpm check:engines` finds no difference.

**The cost now.** The lowest of three runs of `main` and of two runs of the branch, each the median
of seven:

| Design                      |    `main` |    Branch |     Change |
| --------------------------- | --------: | --------: | ---------: |
| Corpus scenarios, 1× and 4× | 18–796 µs | 19–793 µs | −3% to +9% |
| `checkout.fan-out`, 4×      |    239 µs |    259 µs |        +8% |
| Plain tree, 251 nodes       |    4.8 ms |    4.9 ms |        +2% |
| Retried tree, 251 nodes     |   12.5 ms |   15.1 ms |       +21% |
| Full-pool tree, 251 nodes   |   33.3 ms |   33.8 ms |        +1% |

With `Math.log` in place of `log`, the retried tree costs 13% more than `main`. So `log` still
holds about 8 of the 21 points, and `exp` and `pow` hold the rest.

**A trap in the measurement.** The same code ran 3% to 28% slower when the script that timed it
was outside the repository. Outside, no `package.json` marks the script as an ES module, so tsx
compiles it and each module it loads as CommonJS. In that format, esbuild reads each imported
function through a getter at each call. The solver crosses modules at almost every step, so the
getters cost the most where a solve calls across files. A `package.json` with `"type": "module"`
beside the script, or the extension `.mts`, removes the difference. The product is not affected:
the app, Vitest and the bundled CLI are ES modules. Each figure in this section comes from an ES
module, and a timing of one call is the same in both formats.

**A first stage for `exp`.** Most of the cost of `exp` was not in its arithmetic. The scale by
`2^(k/128)` came from a table of tuples, and the scale by `2^n` came from a `DataView` write and
read. Both are now flat `Float64Array` tables. Each holds the same values, so the fast path gives
the same bits and costs about 10% less.

The first stage then keeps `r` as an exact pair and computes `e^r − 1` in plain doubles, to `r⁶/720`.
The scale by the table value `T` is `T + T · s`, as an exact pair. Only the product `T · s` rounds,
and it errs by at most 2^-61.5 of the result. The stage claims 2^-59. It cannot decide about 2.2% of
inputs, and those go to the fast path.

| Check of the first stage                                       |         Result |
| -------------------------------------------------------------- | -------------: |
| Inputs, in five ranges, subnormal and the largest `r` included |     10,000,000 |
| Decided results that differ from the paths behind it           |              0 |
| The same, with the claim tightened to 2^-62 (2,000,000 inputs) |              0 |
| The same, with the claim tightened to 2^-64                    |    differences |
| Mutation: the low half of the table value removed              | the tests fail |
| Mutation: the polynomial cut after `r⁴/24`                     | the tests fail |
| Mutation: the low half of `r` removed                          | the tests pass |

The third mutation changes the result by at most 2^-62.5, which is below the claim. The term stays,
because it is correct and costs one addition. The tightened claims show the real margin: no error
above 2^-62 was found, and some above 2^-64 were.

On one core of the Linux test machine, `exp` costs 28.8 ns where it cost 41.5 ns. The tables alone
give 37 ns. The solves change as follows, each the median of nine, in three runs:

| Design                    |       `main` |       Branch |
| ------------------------- | -----------: | -----------: |
| Six starters at 7 levels  |     71–73 ms |     69–71 ms |
| Plain tree, 251 nodes     | 10.7–10.9 ms | 10.6–10.8 ms |
| Retried tree, 251 nodes   |     29–33 ms |     27–29 ms |
| Full-pool tree, 251 nodes |     80–82 ms |        77 ms |

The snapshot of §6.1 does not change, and `pnpm check:engines` finds no difference.

**What is not done.** A `pow` with an exponent that is not whole still costs 182 ns. The solver
calls it rarely. A first stage of the same kind is the remedy, if a design makes it frequent.
