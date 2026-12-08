# Correctly rounded `exp` and `log`, and a design for `pow`

**Date:** 2026-12-08. **Status:** `exp` and `log` are built and not wired. `pow` is a design only.
Their cost is above the limit, and a decision waits (§4).

`MODEL.md` §8, item 29, decided on correctly rounded `exp`, `log` and `pow`, so that each engine
gives the same bits. The product owner then chose a design of our own by Ziv's method, and not a
port. The limit was 10% of a retried solve: above it, the work stops for a decision.

## 1. What is built

`packages/kzkt/src/simulation/solver/correctly-rounded.ts` exports `exp` and `log`. Nothing in the
solver calls them. They use only the four basic operations, which each engine rounds exactly.

- **The fast path** computes the result as a pair of doubles, to about 2^-75 relative. Then it makes the rounding test of Ziv's method. If each value inside a margin of 2^-70 rounds to the same double, that double is the result.
- **The exact path** runs when the test fails. It computes the result in `BigInt` fixed point at
  192 bits after the point, and doubles the bits until the rounding is certain. `exp(x)` for
  `x ≠ 0` and `log(x)` for `x ≠ 1` are never halfway between two doubles, so the loop ends.
- **The tables** come from `testbeds/correctly-rounded/constants.py`, in decimal arithmetic at 80
  digits. The generated file is `correctly-rounded-tables.ts`.

The fast paths first returned a new array for each pair. The allocation cost more than the
arithmetic, and one shared object for the pair made `exp` 2.4 times faster.

## 2. How it is tested

`tests/correctly-rounded.test.ts` has three checks for each function.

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

## 4. Decisions that wait

- **Whether to build the cheaper first stage**, or to accept a cost above 10%, or to stop.
- **Which design sets the limit.** The bench tree is the worst case, and the corpus pays about
  nothing. The evidence is below.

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

## 5. A design for `pow`

No code is written. `pow` needs three things that `exp` and `log` do not.

### 5.1 The fast path needs a more accurate `log`

`pow(x, y)` is `exp(y · log x)`. An error in `log x` is multiplied by `|y · log x|`, which can be
as large as 745 before the result overflows. So the `log` of `pow` must be accurate to about 2^-80
relative, and the fast `log` of §1 gives about 2^-75. The product `y · log x` is a pair, and `exp`
must accept a pair as its input.

### 5.2 Exact and midpoint cases

A midpoint is a value halfway between two adjacent doubles. If `x^y` is a midpoint, each
approximation of it can fall on either side, and the loop of the exact path never ends. An exact
case, where `x^y` is a double, does not stop the loop: each approximation rounds to that double.
But the exact path must not throw on one.

Write `x = m · 2^e`, with `m` an odd integer. The cases below come from the bit length of the
result. They agree with the bounds of Lauter and Lefèvre (IEEE Transactions on Computers, 2009),
which a person must check against the paper before the code is written.

| Case                                     | When `x^y` can be exact or a midpoint                                    |
| ---------------------------------------- | ------------------------------------------------------------------------ |
| `m = 1`, `x` a power of two              | `e · y` is an integer. `2^-1075` is the one midpoint, and it rounds to 0 |
| `y` a positive integer, `m ≥ 3`          | `y ≤ 34`, because `3^35` has more than 54 bits                           |
| `y = n / 2^k`, `n` odd, `k ≥ 1`, `m ≥ 3` | `k ≤ 5`, `2^k` divides `e`, and `m` is a perfect `2^k`th power           |
| `y` negative, `m ≥ 3`                    | never, because `1 / m^n` is not a binary fraction                        |

**The test.** If `y · 32` is an integer and `|y| ≤ 34`, take the exact `2^k`th root of `m` in
`BigInt`. If the root is exact and its power has 54 bits or fewer, compute `x^y` exactly and round
it once to the nearest double. The rounding of §1 already does this, and it rounds a subnormal
result once, to the subnormal grid, and not twice. If the root is not exact, `x^y` is irrational,
so it is not a midpoint, and the exact path ends.

The test runs only after the fast path fails its rounding test. The fast path does not pay for it.

### 5.3 The exact path has no known bound

The hardest cases of `exp` and `log` are known from exhaustive searches of each double. They need
far fewer bits than the 192 of the first precision. No search like that is possible for `pow`,
because it has two inputs. So nobody knows how many bits the hardest `pow` case needs. The list of
precisions must then continue without a limit, and not throw at 3,072 bits as it does for `exp`
and `log`. It still ends, because §5.2 removes each midpoint.

### 5.4 The special values follow ECMAScript, not C

`**` in ECMAScript differs from `pow` in C. `1 ** NaN` is `NaN`, where C gives 1. `(-1) ** Infinity`
is `NaN`, where C gives 1. A negative `x` with an integer `y` takes its sign from the parity of
`y`, and each `|y|` of 2^53 or more is even. The correctly rounded `pow` must give the ECMAScript
value for each of these, because the solver uses `**`.
