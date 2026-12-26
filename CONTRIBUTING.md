# Contributing

**Issues are welcome. This project does not accept pull requests yet.** A pull request is
closed with a link to this file. Open an issue instead, and the change can come from there.
The project's own changes reach `main` through pull requests that pass CI. The project still
closes a pull request from outside.

A branch gets no preview deployment, because `vercel.json` lets only `main` deploy.

## Issues

Three templates cover most issues:

- **A bug report.** Something in the app or the CLI does not work as its text says.
- **A figure that disagrees with a measurement.** "I measured X, and KZKT says Y." These are the
  most useful issues of all. The solver is only as good as the measurements that check it.
- **A feature request or an idea.** A feature, an improvement, or something that KZKT can do
  better. Tell us what you tried to do and what stopped you. A problem is more useful than a
  solution, because it can have more than one answer.

Open an issue first, before any work, for a change to:

- the solver, or any figure it gives (`docs/reference/MODEL.md`)
- the file format, which is public API (`docs/reference/FORMAT.md`)
- a decision that an ADR records (`docs/adr/`)

## Setup

A clone runs with no GitHub App and no service to start:

```bash
pnpm install
cp .env.example .env.local   # then set AUTH_SECRET: openssl rand -base64 32
pnpm dev
```

`DEV_SIGN_IN=1`, which the example sets, lets you sign in locally with any address. A GitHub
App is necessary only to sign in with GitHub or to push to a repository there.

## The checks

| Check                               | What runs it                                     |
| ----------------------------------- | ------------------------------------------------ |
| `pnpm check`, the full gate         | you                                              |
| lint-staged                         | the pre-commit hook                              |
| the typecheck                       | the pre-commit hook, and `pnpm check`            |
| the style rules                     | the pre-commit hook, and `pnpm check`            |
| the tests of the change             | the pre-commit hook, and CI on each pull request |
| the whole test suite                | CI on each push to `main`, and `pnpm check`      |
| the story suite, with axe           | CI                                               |
| the prose check                     | CI, and `pnpm check`                             |
| the journeys                        | CI, and you with `pnpm test:journeys`            |
| the parity test and the error table | the test suite                                   |

The hooks install with `pnpm install`.

### `pnpm check`

`pnpm check` is the full gate. First it compiles the registry. Then it runs these steps in this
order, and it stops at the first step that fails:

1. `pnpm format:check`: `prettier --check .`
2. `pnpm lint`: `eslint .`
3. `pnpm typecheck`: `tsc --noEmit`
4. `pnpm test`: the `node` and `dom` projects of Vitest
5. `pnpm check:style-rules`: the style rules
6. `pnpm check:ste`: the prose check
7. `pnpm build`: the registry, Storybook, then `next build`

### In CI

`.github/workflows/check.yml` runs each check in a job of its own, in parallel (ADR-053). A pull
request runs only what its change can reach. `scripts/ci/select-checks.ts` makes the selection,
and its header gives the rules. A push to `main` runs each suite whole, in shards. The job
`check` is green only when each job that ran is green, and the branch rule asks for it.
`.github/workflows/design.yml` runs `kzkt check` and `kzkt fmt --check` on the designs in `kzkt/` and
`designs-template/`.

### Before a commit

`.husky/pre-commit` runs these steps:

1. **lint-staged.** It applies `eslint --fix` and `prettier --write` to the staged files.
2. **The typecheck and the style rules,** on the whole project. A staged file can break a file
   that it does not touch.
3. **The tests of the change.** Vitest runs the tests that import a staged `.ts` or `.tsx` file.
   Three kinds of change reach their tests through no import:
   - A Markdown file runs five tests, which read Markdown by path: the link check, the citation
     check, the error table of `MODEL.md`, the style-rule check and the term check.
   - Any other file that is not code, such as a registry file, a manifest, the lockfile or a
     config, runs the whole suite. A deleted file of that kind does the same.
   - A deleted `.ts` or `.tsx` file runs no test, because the typecheck fails on each file that
     imports it.

### The story suite

The story suite, `pnpm test:stories`, renders each story in headless Chromium. Each `play`
function becomes a test. Axe runs on each story at `"error"`, so an accessibility violation fails
the suite. CI runs it, and no hook does. To run it on your machine, install a Playwright browser:

```bash
pnpm exec playwright install chromium
```

### The prose check

`pnpm check:ste` runs `scripts/check-ste-terms.ts`. The docs use Simplified Technical English, with
the project terms of `docs/reference/STE-TERMS.md`. The script makes the checks that need no word
list:

- a word from the table "Words to avoid in prose" in `docs/reference/GLOSSARY.md`
- a Latin abbreviation (rule KZ-5)
- a heading of more than 10 words

It checks each tracked `.md` file, except the records in `docs/adr/`, `docs/roadmaps/` and
`docs/evidence/`, and the two plain English files. The full ASD-STE100 checker is the
`simplifying-technical-english` skill, which you install apart from this repository.

### The style rules

`pnpm check:style-rules` runs `scripts/check-code-style.ts`. It checks the rules of `code-style.md`
that ESLint cannot express.

`scripts/check-code-style.legacy.json` is the legacy list. It holds what a rule found on the day
that the rule landed. A listed finding prints as `info`, with `[legacy list]` after it. A finding
past the count of its entry fails.

The legacy list only gets shorter. An entry that its rule now finds fewer times fails the check.
`pnpm check:style-rules --prune-legacy` lowers each entry to what the tree has. It cannot add an
entry or raise a count. Only an edit by hand can do that, and review sees it.

### The journeys

`pnpm test:journeys` runs Playwright on `tests/journeys/`, a spec for each journey of
`docs/reference/JOURNEYS.md`. It needs the developer sign-in. If a dev server runs in the same
folder, Playwright uses it, and that server must have `DEV_SIGN_IN=1`. If not, Playwright starts
`pnpm dev` with `DEV_SIGN_IN=1` on a free port. It does not use the server of another folder.

The journeys are not in `pnpm check` or in a hook. CI runs them (ADR-053). A story that fails
today has no `test.fail` marker. Section 6 of `JOURNEYS.md` is the only record of it.

### The parity test and its sign-off

`tests/simulation/solver-parity.test.ts` holds solver output, captured, not calculated by hand. The tests in
`tests/event-simulation/` read the error table in `docs/reference/MODEL.md` §9. Both run in
`pnpm test`.

A solver change that moves a figure fails them. To move a figure on purpose, change it in the same
commit. Record the reason and the sign-off of the product owner in the header of the parity test.
Then add a line to the changelog (`docs/reference/DOCS.md` §6).

`pnpm check:engines` compares each figure of the solver in Node with the same figure in Chromium,
WebKit and Firefox. It is not in `pnpm check`, because it needs the three browsers on disk.

## What to read first

- `CLAUDE.md`: the invariants, the layout, and what not to do.
- `docs/reference/MODEL.md`: what the solver models, and what is known to be wrong.
- `code-style.md`: the conventions, which the style check enforces.
