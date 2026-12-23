# How KZKT was built

KZKT was built with AI coding sessions: Claude Code, running Claude Opus and Claude Sonnet. This
page says how that work was organised, what stopped a bad change from landing, and five things the
record shows that the process had to learn.

## How the work was organised

**One phase at a time, and a record of each.** The work went in phases, in the order that
[`ROADMAP.md`](../ROADMAP.md) gives. Each phase has one file in [`docs/roadmaps/`](roadmaps/) (69 at
the time of writing, plus `interludes.md` for the work between phases). A record says what
shipped, what was decided, and what the build found that the plan did not expect. Some of the most
useful parts of those files are the plans that turned out wrong.

**Each decision is an ADR, with the options that lost.** [`docs/adr/`](adr/) holds 48 of them. A
decision that changes gets a new record that supersedes the old one, and the old one stays as it
was, so the reason for anything that looks arbitrary is still there to read.

**Two files are binding on every session.** [`CLAUDE.md`](../CLAUDE.md) holds the invariants (for
example, `solve()` is pure, and a design is always simulable) and a "Do not" list.
[`code-style.md`](../code-style.md) holds the conventions for TypeScript, React and Next. A session
that breaks one of them has made a defect, not a style choice.

**Later, parallel sessions.** In the later phases several Claude Code sessions ran at once, each in
its own git worktree on its own branch. One more session planned the work, read what the others
produced, and integrated it. The work was split by what decides whether it is right:

- **Sonnet** took work where a machine proves the result: a rename that the type checker and the
  tests confirm, a change whose figures must not move, a sweep that a script can verify.
- **Opus** took work where judgement decides: the design of a change, a reading of the model, the
  wording of a document.
- **Opus read every range of commits that Sonnet made**, before it was integrated. That read finds
  what the checks cannot: a rename applied to a word with a second meaning, or a help text that
  now contradicts itself.

The heavy runs (the whole test suite for each commit, the story suite in a browser, and the solver
sweeps) ran on a separate machine, so that the laptop stayed free for the sessions.

## The gates

A change had to pass each of these before it could land. Each one is a file in the repository.

- **Strict TypeScript.** `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`
  (`tsconfig.json`). No `any` in the engine or in the pure contexts.
- **ESLint fences** (`eslint.config.ts`). The contexts and the engine may not import `react`,
  `pixi.js`, `zustand` or `node:*`. The renderer may not read a store. The impure side is the one
  that is marked, so a new file is fenced until it earns its way out. The simulation
  (`packages/kzkt/src/simulation`) may not call the transcendental `Math` functions or use `**`,
  because they round differently in different JavaScript engines. One module of correctly rounded
  versions is the exception.
- **Style rules that ESLint cannot express** (`scripts/check-code-style.ts`, 51 rules). They check
  file content rather than paths: a server component that imports the renderer, a server-only
  module without its marker, and names that the glossary has retired. Code that broke a rule
  before the rule existed is on a legacy list, and that list can only get shorter.
- **A prose checker and a link checker.** `pnpm check:ste` checks the documents against the
  project's table of terms to avoid, for Latin abbreviations, and for the length of a heading. The
  full Simplified Technical English checker is a separate tool. `tests/docs/docs-links.test.ts` fails on
  a link or an anchor that leads nowhere.
- **The tests.** 258 test files run under Vitest. The pre-commit hook (`.husky/pre-commit`) runs
  the type check, the style rules, and the tests related to what changed. CI runs the rest in
  parallel jobs: the format check, the lint, the whole suite, the story suite, the journeys and
  the build. The story suite renders every Storybook story in Chromium with axe at "error". A
  pull request runs only the checks that its change can reach.
- **The error table.** `tests/simulation/solver-parity.test.ts` and the event-simulation tests read the
  table in [MODEL.md §9.2](reference/MODEL.md#92-the-error-table). A solver change that moves a
  figure past its tolerance fails them.

One more check is not a gate. `pnpm check:engines` solves each design in Node and in Chromium,
WebKit and Firefox, and fails if any number differs in its last bit. It runs on demand, because it
needs the three browsers on disk.

## Five lessons

### 1. A visual channel needs a mark that can contradict it

The traffic animation ran backwards, from target to source, for 698 commits. It survived because
the one mark that states an edge's direction on its own, the arrowhead, was drawn under the port
on every edge. Two errors, each hiding the evidence for the other. No test could have caught it:
the dashes were on the path and spaced correctly, and nothing asks which way time runs. A person
found it by looking at a board where the arrowhead showed for the first time
([Phase 45](roadmaps/45-an-edge-you-can-aim.md)).

The reasoning that had removed the arrowhead was "the animation already shows direction". That is
true only when the animation is right, and the arrowhead was the only check on whether it was. A
second channel that says the same thing looks like waste until it is the only thing that catches
something.

### 2. A unit test cannot say a value is worth passing

The first step of [Phase 40](roadmaps/40-propose-from-the-canvas.md) shipped four defects in a row:
a prefilled title that was generic by construction, "pull request" said to a GitLab user, a
euphemism on a control that nobody could find, and an offer wired to an event that never fires.
1,748 tests passed through all four. Each one was found by opening the app and using it. Where the
only witness to a value is the running product, the plan has to include time to look at it.

### 3. A second model is an instrument, not an answer

The board computes its figures from formulas, not by simulating requests, because the same design
must give the same answer at once ([ADR-010](adr/010-solve-is-pure.md)). KZKT also has an event
simulation, which runs small designs request by request. It measures how wrong the formulas are,
and it never answers for them: nothing the board shows comes from it. It is itself checked against
exact results before its readings count ([Phase 57.5](roadmaps/57.5-a-figure-you-can-check.md)).
The temptation is always to let the more faithful model answer where the formulas are weak. Doing
so would give up the property that makes the board useful.

### 4. A figure moves only with a sign-off

A solver change that moves a figure in the error table fails the tests. It can land only with the
table row changed in the same commit and the product owner's sign-off recorded in the header of
`tests/simulation/solver-parity.test.ts` ([MODEL.md §9.3](reference/MODEL.md#93-how-a-row-changes)). A repair
arrives with the row that proves it, and a regression cannot arrive quietly. In practice this
meant that a session that saw a figure move had to stop and ask, however sure it was that the new
figure was better.

### 5. A passing test may no longer check anything

A rename changed the `rate` of a request class to `traffic`. The code that clamps out-of-range
input kept writing a key named `rate`, so a clamped value was dropped and the solver read the raw
one. With a share or an rps of NaN or Infinity, 43 and 46 figures on the checkout starter were not
finite. The test for out-of-range values kept passing the whole time, because its workload cases
set keys that the workload no longer had: they tested nothing. The fix is the commit "the clamp of
a request class writes the clamped traffic, and the workload cases of the out-of-range test use
the keys the workload has".

The practice that goes with it: a task is marked done only when it is done, and the check
of a rename includes the tests that should have failed and did not.
