---
status: accepted
supersedes: "ADR-043"
date: 2026-12-23
deciders:
  - Guilherme Doval
related:
  - Phase 56
tags:
  - testing
  - ci
---

# ADR-052: CI runs every check, and a pull request runs what its change can reach

## Context

ADR-043 took the story suite out of CI. On the 2-vCPU runner of the private repository, the
browser lost the Vite server of the suite in six of eight runs. Nobody proved the cause, and the
record said that the evidence pointed to a limit of that runner. The suite then ran in a
pre-push hook on the Mac, and the journeys ran only by hand.

Two things changed:

- **The repository is public.** GitHub gives a public repository a larger standard runner:
  4 CPUs and 16 GB of memory, against 2 CPUs and 8 GB for a private one. Each job prints its
  core count, and each job of the trial printed 4.
- **One check took too long.** Each pull request ran the whole of `pnpm check` in one job: 4 to
  8 minutes, and the unit tests used 190 s of it. The story suite and the journeys were not in
  it.

**The trial on the public runner.** The whole story suite ran ten times in parallel, on
2026-12-23. All ten runs passed: 84 files and 375 tests each, in 93 s to 145 s. No log has the
signature of ADR-043 ("Failed to fetch dynamically imported module" or "Cannot connect to the
iframe"), and the suite has no retry that can hide one. Nobody proved the cause, but the failure
does not occur on this runner.

## Decision

**CI runs every check: the format, the lint, the types, the style rules, the unit tests, the
stories, the journeys and the build.** A pull request runs only what its change can reach, in
parallel jobs. A push to `main` runs each suite whole, in shards over several machines. One job,
`check`, is green only when each job that ran is green. The pre-push hook goes, and the
pre-commit hook stays.

## Consequences

- **A pull request selects its checks from its changed files.** `scripts/ci/select-checks.ts`
  makes the selection:
  - Changed code runs the unit tests and the stories that `vitest related` finds from it.
  - A file that no import reaches runs each suite whole. Such a file is a stylesheet, registry
    YAML, the lockfile, a configuration file at the root, or a test setup file.
  - A test that reads the tree from the disk (`git ls-files`, or a recursive `readdirSync`) runs
    on each pull request. An import does not show what such a test reads.
  - A test or a helper that names a changed file, its file name or its folder runs too. Thus a
    change to `MODEL.md` alone runs the tests that read their figures from it.
  - The journeys run for each change that can reach the app.
- **A fault that the selection does not see shows only on `main`.** A push to `main` deploys at
  once, so the cost of a gap is a deploy of a defect. The full run on each push to `main` finds it
  within minutes. The answer to a gap is a better selection, not a full run on each pull request.
- **The branch rule does not change.** It asks for one check named `check`. The job that sums up
  the others has that name. It counts a skipped job as passed, so it does not wait on a job that
  the selection skipped.
- **A runner has no GPU.** Headless Chromium draws WebGL on the CPU there, and the board is
  slower than on the Mac. The macOS GPU flags of `playwright.config.ts` apply only on macOS.
- **A contributor waits for CI, not for a hook.** Before this record, a push waited for the whole
  test suite and the story suite on the machine of the contributor.

## Alternatives considered

| Option                                          | Why it lost                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Keep the stories in the pre-push hook           | A push waited minutes on the Mac, and a contributor could skip the hook                     |
| Run every check whole on each pull request      | A small change waited for the whole suite                                                   |
| A list of the tests that read the disk, by hand | A new test of that kind is missing from the list until somebody adds it                     |
| The stories in a container with set limits      | ADR-043 named it as the way to prove the cause, and the larger runner made it not necessary |

## References

- ADR-043, which this record supersedes, has the signature of the old failure.
- GitHub, "GitHub-hosted runners", for the runner sizes of public and private repositories.
