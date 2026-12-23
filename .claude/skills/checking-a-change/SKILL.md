---
name: checking-a-change
description: How to check a change before it is committed or pushed — which checks run where, the tests that the hook's selection cannot find, writing a test that fails when it should, the story and journey suites, looking at the running app, and the dev server's traps. Use when running or choosing checks, writing or fixing a test, splitting one file across commits, or confirming a change in the browser. Not for checking a solver figure (changing-the-solver) or reading the board in a browser (working-on-the-board).
---

# Checking a change

A green check means what it ran, and nothing more. This skill says what each check covers, what
none of them covers, and how to close the gap. `code-style.md` is binding for the code itself
and names the reason for every rule the style check reports.

## 1. What runs where

- **Before a commit**, `.husky/pre-commit`: lint-staged (ESLint and Prettier on the staged
  files), then the typecheck, the style rules and a selection of tests. Its header says how it
  selects them.
- **In CI**, `.github/workflows/check.yml`: format, lint, typecheck, style rules, the STE check,
  the unit tests, the stories, the journeys and the build, in parallel jobs. A pull request runs
  what its change can reach (`scripts/ci/select-checks.ts`). A push to `main` runs everything.
- **By hand only**: `pnpm bench`, and the testbeds under `docs/evidence/testbeds/`. Why the
  stories and the journeys run in CI: `docs/adr/052-ci-runs-every-check-and-a-pull-request-runs-what-its-change-can-reach.md`.
- **After a dependency change**, check the lockfile with a frozen install. An offline install
  that is not frozen rewrites `pnpm-lock.yaml` and drops the optional packages of other
  platforms, and CI then fails. If an install cannot reach the network, edit the importer block
  by hand and check it with `pnpm install --offline --frozen-lockfile`.

## 2. The tests the hook's selection cannot find

`vitest related` finds a test through its imports. A test that reads a file by path is invisible
to it.

- A Markdown file reaches its tests only through the list in `.husky/pre-commit`. Some tests read
  a doc by path (for example `tests/event-simulation/error-table.test.ts` reads `MODEL.md`).
  When you change a doc, search `tests/` and `scripts/` for its file name and run what reads it.
- A file that is not code or prose (registry YAML, JSON, a config) runs the whole suite.
- After a rename that touches a test id, a label or a kind that a story reads, run
  `pnpm test:stories` before you commit, not only before the push. A story literal can hold an
  old key behind a spread, where the typecheck does not see it.

## 3. A test that fails when it should

- **Check that a mutation applied.** When you mutate code to prove a test catches a fault,
  assert that the target text is present before you replace it, and print a confirmation from
  the mutation script. A mutation that never applied looks exactly like a strong suite. Restore
  from a copy taken first, and run the baseline again to prove the restore. An untracked file
  has nothing to check out, so `git checkout` restores nothing there: stage it first or put the
  text back by hand.
- **An absence assertion pins a gap, not a behaviour.** `toBeNull()` or `toBeUndefined()` keeps
  passing after the gap is filled. Prefer asserting the positive alternative (an `href`, a
  value). If you must assert an absence, say beside it what makes it true. When a feature could
  fill a known gap, search for the assertions about that gap.
- **A unit test checks that a value is passed on faithfully, never that it is worth passing.**
  Where the only witness to a value is the running product, open it and look. The Phase 40 record
  (`docs/roadmaps/40-propose-from-the-canvas.md`) has four defects that a full suite passed.

## 4. Test setup traps

- **IndexedDB.** LightningFS opens its database in its constructor, so `fake-indexeddb` must be
  loaded before the module under test is evaluated.
- **`@/shared/infra/auth` is a stub in every test project** (`vitest.config.ts`,
  `tests/stubs/auth.ts`), because the real module needs Next's bundler. A function added to
  `auth.ts` that is not about the session is then untestable, and the typecheck does not notice,
  because the stub and the module share no interface. Keep `auth.ts` to the session, and put
  anything else in its own file in `src/shared/infra/`.
- **`server-only`** is stubbed the same way (`tests/stubs/server-only.ts`).

## 5. Journeys

- `pnpm test:journeys` runs `tests/journeys/` with Playwright against `pnpm dev` on port 3000,
  signed in with the developer sign-in (`DEV_SIGN_IN=1`). `playwright.config.ts` starts the
  server or reuses the one running.
- Each suite owns its data: it seeds what it needs and empties the workspace after it, with
  `emptyWorkspace` and `expectEmptyWorkspace` (`tests/journeys/workspace.ts`).
- A journey reaches the board through the dev build's stores on `window`, never by pixels
  (`tests/journeys/board.ts`).
- A story that fails today is recorded in `docs/reference/JOURNEYS.md` §6.

## 6. Looking at the running app

- **Keep one dev server running.** `next build` keeps `.next/dev`, so `pnpm check` and
  `pnpm build` can run beside `pnpm dev`. Run the sub-checks while you iterate and the full check
  before you commit.
- **After installing a package that Next lists as a peer** (Playwright, Sass, React), stop the
  dev server, move `.next/dev` aside, and start it again on the same port. pnpm moves Next's
  folder, and a running server goes on loading the old one: pages stop hydrating while the
  typecheck and the tests pass. If the board ignores clicks, check whether React hydrated before
  you debug the component.
- **A stale `.next/dev`** can also fail with a "Module not found" for a font. Move it aside and
  start again.
- **`next dev` rewrites `next-env.d.ts`.** Restore it before you commit.
- **Test a missing `.env` in the real project directory**, with the file moved aside, not in a
  copy. A copy with a symlinked `node_modules` makes Turbopack refuse to start, and a hardlinked
  one makes every request fail in `proxy.ts`, which looks like a product bug and is not.
  `src/proxy-exemptions.ts` says which routes answer without a session.
- **A deployment needs `WORKSPACE_KEY_SECRET`**, the secret that makes the key for each
  account's private designs. If it is lost, nobody can read those designs again. `README.md`
  says how to set it up.

## 7. One file across two commits

When one file holds two changes that belong to two commits, check each commit's own tree, and
do not use `git stash` for it: a pop brings a partially staged file back at its committed
version and drops the unstaged half without an error. Instead:

1. Copy every modified file aside first.
2. Build the commit's tree through a separate index: `GIT_INDEX_FILE=<scratch>/next.idx git read-tree HEAD`,
   then `git add <paths>` with the same variable, then
   `git checkout-index -a --prefix=<scratch>/tree/`.
3. Stage the partial version of the split file as a blob:
   `git update-index --add --cacheinfo 100644,$(git hash-object -w <partial file>),<path>`.
4. Link `node_modules` into the scratch tree, and run the format, lint, typecheck, tests and
   style rules there. Compare the working files with your copies before the next commit.

## 8. When the style check fails

`scripts/check-code-style.ts` reports rule ids. `code-style.md` names every id with its reason,
including the boundary rules that ESLint cannot see (BD001 to BD004). A legacy list
(`scripts/check-code-style.legacy.json`) holds the findings from the day a rule landed. Fix a new
finding rather than list it. After you fix a listed one, `pnpm check:style-rules --prune-legacy`
lowers the list to what the tree still finds; it never raises a count or adds an entry.
