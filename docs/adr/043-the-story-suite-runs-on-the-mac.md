---
status: superseded
superseded_by: "ADR-052"
date: 2026-12-07
deciders:
  - Guilherme Doval
related:
  - Phase 56
tags:
  - testing
  - ci
---

# ADR-043: The story suite runs on the Mac, before each push, and not in CI

## Context

The story suite renders each story in headless Chromium, with axe at `"error"`. Until this
record, CI ran it after `pnpm check`, in the Playwright container.

On the 2-vCPU runner of this private repository, the suite failed or stopped in six of eight
runs from 2026-12-06 to 2026-12-07. It passed on each run on the Mac.

Each failure has the same signature:

- The browser cannot fetch a module from the Vite server of the suite: "Failed to fetch
  dynamically imported module".
- The next file cannot load its iframe: "Cannot connect to the iframe", with "Received URL:
  unknown due to CORS", which is the error page of Chromium.
- There is no assertion failure, and the run stops after 44 to 50 of 65 files.

On 2026-12-07 the suite stopped after 60 files and wrote nothing for 23 minutes, until the
30-minute limit of the job cancelled it.

Two earlier repairs did not stop it. One file at a time (`fileParallelism: false`) was for
contention between files. `--ipc=host` was for the shared memory of the container.

**What the investigation found.**

- **The failure is not in a story.** The file order is the same on each run. The failures came
  at files 44, 44, 46, 46 and 50, and the stop at file 61.
- **The failure comes late in the run.** Each run that failed finished its last file between
  74 s and 86 s after it started. A run that passes ends at approximately that time.
- **The failure is not a late bundle of a dependency.** Vite writes "new dependencies
  optimized" or "optimized dependencies changed. reloading" when it bundles again during a
  run. No log has those lines. With an empty cache on the Mac, the first bundle found all 92
  dependencies.

Nobody proved the cause on the runner. The evidence points to a limit of the 2-vCPU runner,
because the browser loses the server and no file or dependency explains it. To prove it, the
suite must run in the same container at the same limits. The product owner chose to move the
suite to the Mac.

## Decision

**The story suite runs on the Mac, in a pre-push hook, and CI does not run it.** CI runs
`pnpm check` on the runner with no container, because the Playwright image carried browsers
for the story suite only.

## Consequences

- **The gate holds where the work is done.** The hook runs the suite before each push from a
  clone that has it, in approximately 30 seconds. Axe stays at `"error"`.
- **A push can skip it.** `git push --no-verify` and `HUSKY=0` skip the hook, and CI does not
  catch what they let through. The earlier record of this choice said that a gate that nobody
  runs does not stay strict. The hook is the answer to that, and it holds only while it stays
  on.
- **Nothing checks the stories of a pull request from another clone.** CI runs `pnpm check`
  on it, and nothing more.
- **CI is faster.** The job does not pull an image of 949 MB and does not run a step of
  approximately 80 seconds.
- **The failure on the runner stays unexplained.** If the suite returns to CI, start from the
  findings above, and reproduce the failure first.

## Alternatives considered

| Option                                          | Why it lost                                               |
| ----------------------------------------------- | --------------------------------------------------------- |
| Reproduce on a Linux box at the runner's limits | The product owner chose to move the suite to the Mac      |
| A larger runner                                 | A cost each month for one step, with the cause not proved |
| `retry` on the story project                    | A retry does not recover a run that stops for 23 minutes  |
| `continue-on-error` on the step                 | The step then costs time and gates nothing                |

## Implementation notes

- `.husky/pre-push` runs `pnpm test:stories`.
- `.github/workflows/check.yml` has no container and no story step.
- `vitest.config.ts` lost `storybookUrl`. Only CI set `SB_URL`, and on the Mac the link to a
  failed story goes to `localhost:6006`.
