# Contributing

**Issues are welcome. This project does not accept pull requests yet.** A pull request is
closed with a link to this file. Open an issue instead, and the change can come from there.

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

```bash
pnpm check          # format, lint, typecheck, test, style rules, build
pnpm test:stories   # each story in Chromium, with axe
pnpm test:journeys  # the user journeys in Playwright, against the dev server
```

## The hooks

The hooks install with `pnpm install`.

- **Before a commit:** lint-staged, the typecheck and the style check. Then the tests that import
  a staged `.ts` or `.tsx` file.
- **Before a commit, for a change that no import reaches:** a commit that changes or deletes a
  Markdown file also runs three tests. They read Markdown by path: the link check, the style-rule
  check and the term check. A commit that deletes a `.ts` or `.tsx` file runs no test for it,
  because the typecheck fails on each file that imports it. A commit that changes or deletes any
  other file runs the whole suite. A registry file, a manifest or a config reaches its tests
  through no import.
- **Before a push:** the whole test suite, then the story suite in Chromium. The story suite needs
  a Playwright browser: `pnpm exec playwright install chromium`.

## What to read first

- `CLAUDE.md`: the invariants, the layout, and what not to do.
- `docs/reference/MODEL.md`: what the solver models, and what is known to be wrong.
- `code-style.md`: the conventions, which the style check enforces.
