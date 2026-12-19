<!-- Title: type(scope): description, the same form as a commit. One change for each PR. -->

## What changes

<!-- One to three sentences that a user of the app understands. -->

## Why

<!-- The problem that it solves. Link an issue if there is one. -->

## Before and after

<!-- Necessary for each change that a person can see. The same page, state and width on each side. -->

| Before | After |
| ------ | ----- |
|        |       |

## Testing

### Automated

<!-- What ran, with the counts. -->

- [ ] `pnpm check`
- [ ] The story suite (`pnpm exec vitest run --project stories`)
- [ ] The journeys (`pnpm test:journeys`), if a flow changed
- [ ] New tests, if any

### By hand

<!-- What you did in the running app: the widths, signed in or signed out, and the steps. -->

## Risk

- [ ] No solver figure moves (if one does: the sign-off in the header of `tests/solver-parity.test.ts`)
- [ ] No change to the file format (if there is one: `FORMAT.md` and a migration)
- [ ] No data migration
- [ ] No public name changes (a rule id, CLI output, a key in a file)

## Not in this PR

<!-- What is left, and where it goes. -->
