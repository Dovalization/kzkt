<!-- Title: type(scope): description, the same form as a commit, about 60 characters. One change for each PR. -->
<!-- Leave out a section that does not apply. -->

## What changes

<!-- One to three sentences that a user of the app understands. -->

## Why

<!-- The problem that it solves. Link an issue if there is one. -->

## Before and after

<!-- Necessary for each change that a person can see. One heading for each view, with the same page, state and width on each side. Attach the images to the PR. -->

### A short name for the view

**Before**

**After**

## Testing

### Automated

<!-- What ran, with the counts. -->

- [ ] `pnpm check` (CI runs it on the PR)
- [ ] The stories that the change reaches (`pnpm exec vitest related --run --project stories <changed files>`), or all of them for a stylesheet change
- [ ] The journey of each flow that changed (`pnpm test:journeys <spec>`)
- [ ] New tests, if any

### By hand

<!-- What you did in the running app: the widths, signed in or signed out, and the steps. -->

## Risk

- [ ] No solver figure moves (if one does: the sign-off in the header of `tests/simulation/solver-parity.test.ts`)
- [ ] No change to the file format (if there is one: `FORMAT.md` and a migration)
- [ ] No data migration
- [ ] No public name changes (a rule id, CLI output, a key in a file)

## Not in this PR

<!-- What is left, and where it goes. -->
