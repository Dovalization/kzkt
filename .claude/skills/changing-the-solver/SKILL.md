---
name: changing-the-solver
description: How to change the solver in packages/kzkt/src/simulation and show what the change did to the figures. Covers what to read first, the product owner's sign-off on a figure that moves, the checks that find a move the corpus hides, repairs of a known defect, rows of the error table, speed work, and the app's solve worker. Use when editing the solver, a registry figure it reads, the event simulation in tests/event-simulation, or a solver benchmark. Not for drawing the board (working-on-the-board) or for what a design file says (changing-the-file-format).
---

# Changing the solver

The solver is closed-form propagation plus a fixed point. `docs/reference/MODEL.md` is canonical
for what it models and why. This skill is the procedure around a change; each step points at the
doc or the tool that holds the detail.

## 1. Read first

- `docs/reference/MODEL.md`, at least §0, the section you are changing, §7 (limitations) and §8
  (known defects and open decisions).
- Invariants 1 and 2 in `CLAUDE.md`: `solve()` is pure, and load is a vector per request class.
- `docs/adr/010-solve-is-pure.md`. It is also why the solver is not a discrete-event simulation.
  The one in `tests/event-simulation/` is a test instrument that measures the solver's error.
- `docs/reference/GLOSSARY.md` for the name of anything you add. A name the glossary does not
  have is a question, not a choice.

## 2. Before you start

- **Check that a finding is new.** Search `docs/evidence/scope-product-audit.md` (the A
  observations) and MODEL.md §7 and §8 for it. A match is a confirmation: report it with its id.
- **State what a test is for.** Before you build or run a check, write down the decision it
  informs, the result that would change that decision, and the limit of what it can claim. Read
  the instrument's code, not its description.
- **Pick the instrument by the question.** A mechanism question (does this formula hold for a
  known server count, load, timeout or retry policy) needs a controlled instrument where every
  input is known: the event simulation, or a small testbed such as the bounded server in
  `docs/evidence/scope-queueing-discipline.md`. A shape question (do real systems look like the
  model assumes) needs production data at scale. A demo stack on one machine answers neither,
  and nor does a real database on one machine. To check the event simulation itself, find an
  exact answer for the structure first (queueing theory, or Little's law on its output).

## 3. Rules the solver keeps

- Each node carries a `Derivation`: its equation, the named terms and the edges that
  contributed (`packages/kzkt/src/simulation/output.ts`). Add the terms with the computation, not
  afterwards.
- A known error is not changed quietly. MODEL.md §8 is the live list, and
  `docs/evidence/scope-simulation-audit.md` reproduces each item with its options.

## 4. A change that moves a figure

A change that moves an output figure (latency, utilisation, a served rate, a status) needs the
product owner's sign-off before it lands. Show the old and new figures and the reason. After the
sign-off, record the move and its reason in the header of `tests/solver-parity.test.ts`, then
update the pinned values there. If a row of the error table moves, MODEL.md §9.3 says how the row
changes in the same commit.

## 5. Checking for a move

"No figure moved on the corpus" is a claim about the corpus only. Run these on both sides of the
change, and on a prototype before you ask for its sign-off.

- `docs/evidence/testbeds/concurrency-ceiling/signoff.ts dump` and `compare`. It solves the
  corpus and the retried bench trees at the ladder's rungs.
- `scripts/same-figures/snapshot.ts write` and `compare`. Decode its `f64:` values before you
  read a difference.
- `docs/evidence/testbeds/model-trust/one-edit-sweep.ts dump` and `compare`. It solves each
  starter with one edit, at 96 traffic levels, and finds what the corpus misses.
- `docs/evidence/testbeds/model-trust/starter-levels.ts` prints the bands where a starter does
  not settle, and `tests/scenario-solve.test.ts` solves each starter at every slider position.
- `scripts/one-edit-fleets.ts <file>` in this folder. It compares each scaled fleet in the
  sweep's designs with what its load asks the scaler for, and counts the settled solves that
  hold a fleet above that.

How to read the results:

- **Split by outcome.** A solve that does not settle stops on whatever round the cap lands on,
  so its figures move under any change to damping. Report settled and unsettled solves apart, and
  read a prototype's unsettled count against `main`'s, not only its own before and after.
- **Read the settled moves, not only their count.** On each side, list the steps where a node's
  served rate falls by more than 1% as traffic rises. Diff the two lists, and read the
  `ceilingDerivation` of the largest new one.
- **Solve a design with more than one fixed point.** `retriedTree` in `tests/bench/designs.ts`
  at 2×, 4× and 8× has retries, a timeout and a pool ceiling, and a change can move it from one
  fixed point to another while the corpus shows no status change.
- **Probe the shapes no starter has**, and diff each against `main`:
  - a component whose rate is derived (`cold-storage`, `realtime-server`), with a measured
    service-time pair wider than the registry's;
  - a wait cycle bounded by a `timeoutMs`;
  - a retried call with a timeout into a pool at its limit:
    `docs/evidence/testbeds/concurrency-ceiling/retried-pool.ts board`;
  - a node with 1 to 4 servers or a short queue: `low-rate-gateway.ts` and
    `short-queue-store.ts` in the same folder.
- **Run every testbed in `docs/evidence/testbeds/concurrency-ceiling/`** that prints the board
  beside the event simulation, on both sides, and diff the board columns. `retried-tree.ts board`
  is the one to run for any change to a pool's wait.
- **Trace every failing test to its cause.** A test that fails on a prototype is evidence until
  you know why. Do not count it among the tests that the landing will update.

## 6. A repair

A testbed for a §8 item usually sits at one end of a range. A repair can pass every item
testbed and fail between them.

- Sweep the input the change branches on (thread count, load), and add a case where two limits
  bind together, such as busy servers and threads held on calls. `thread-sweep.ts` and
  `held-threads.ts` in `docs/evidence/testbeds/concurrency-ceiling/` are the pattern.
- Read a new latency form across a regime boundary before you measure its accuracy: print the
  p50 and p99 just below a pool's limit and at it. A figure that is higher below the limit than at
  it can leave a design with retries and a timeout with no steady state.
- A p99 at 0.9 of the rate or above needs five seeds of 900 simulated seconds. One short seed is
  not enough to compare.
- A parameter that a component does not expose is ignored without an error. Check that a row
  changes when the parameter does. `NO_QUEUE_COMPONENT_ID` in `tests/event-simulation/regimes.ts`
  is the App Server with no queue.
- "The error table does not move" is weak evidence when no row exercises the changed terms.

## 7. A row of the error table

MODEL.md §9.2 is the table and its tolerance, and `tests/event-simulation/error-table.ts` runs it.

- A new row must fit the stated tolerance. Measure five seeds (`EVENT_SIMULATION_SEED` plus 0 to 4) at the row's own run length before you propose the design.
- A row must also fit `DESIGN_TIMEOUT_MS`, on CI's two-core runner. Time one run first.
- Keep each caller below its own rate unless the row is about that. A caller at its rate has a
  queue of its own, and that queue spreads the seeds.

## 8. Speed

`docs/evidence/scope-solver-performance.md` is the record of the speed work, including what was
tried and measured as not worth it.

- `pnpm bench` reports and asserts nothing, so it is not in `pnpm test`.
- `tests/solver-scaling.test.ts` guards against a walk going quadratic. It asserts a loose bound
  on the ratio of two sizes, not a time.
- `tests/bench/designs.ts` generates the scale fixtures. The corpus is for meaning, and the
  generated trees are for size.
- `node --cpu-prof --import tsx <script>` gives self-time for each function. A profile does not
  show redundancy, and it is a profile of the design it ran on: a design with retries costs more
  per round than one without.
- Diff a shortcut against the path it replaces, and time it. A shortcut can change a settled
  answer, and it can be slower than no shortcut.
- Time solves with a script inside this repository. A `.ts` script run from outside it compiles
  the engine as CommonJS, which makes whole solves slower (`docs/evidence/scope-correctly-rounded.md`
  §6.4). Time both sides the same way.

## 9. The live answer in the app

The app solves in a Web Worker, never on a server. The protocol is in the docstrings of these
files; read them before you change one.

- `src/components/canvas/use-solve-worker.ts`: the live answer's worker, with a sequence id
  per request, a superseded reply dropped, one question queued at most, the last answer held,
  and an inline fallback that writes to the console.
- `src/components/canvas/solution-provider.tsx`: the first answer is computed inline, so the
  first render has one and hydration matches.
- `src/components/canvas/solve-protocol.ts`: what crosses to the worker.
- `src/components/canvas/use-ladder-pool.ts` and `planLadder` and `readLadder` in
  `packages/kzkt/src/simulation/traffic-sweep.ts`: the headroom ladder on a pool of workers.
  `docs/adr/045-the-ladder-is-a-plan-of-solves-on-a-pool.md` is the decision.

## 10. Editing MODEL.md

Edit it with plain string replacement. A regular expression that allows any whitespace between
words can backtrack for minutes on its padded tables.

Tests read MODEL.md. `tests/event-simulation/error-table.test.ts` counts the rows of §7
(`LIMITATION_COUNT`) and reads §9.2, so a commit that adds or removes a §7 row changes that count
too. Run `tests/event-simulation/` after any edit to §7 or §9.
