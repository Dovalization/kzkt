---
status: accepted
supersedes: "ADR-016"
date: 2026-12-07
deciders:
  - Guilherme Doval
related:
  - Phase 22
tags:
  - strategy
  - licence
---

# ADR-041: One licence, Apache-2.0, for the whole repository

## Context

ADR-016 split the repository into two licences. The engine in `packages/kzkt/` used
Apache-2.0, and the app used AGPL-3.0. The engine runs in the CI of other teams, so it needs a
licence that their legal teams accept. The app was to be a hosted product, and AGPL stops a
another project that hosts a closed, changed copy of it.

The licence review in `ROADMAP.md` asked one question before the repository opens: must the
licence stop that project? On 2026-12-07 the product owner answered no. KZKT is a showcase
and a tool, not a hosted product. So the reason for AGPL is gone.

## Decision

Apache-2.0 covers every file in the repository. The root `LICENSE` and
`packages/kzkt/LICENSE` hold the same text. The package keeps its own copy because it ships
alone.

## Consequences

- **Anyone can host a closed, changed copy of the app.** This is the cost, and the product owner
  accepts it.
- **The engine does not change.** It was Apache-2.0 before this record, so a user of the
  engine has nothing to do.
- **Contributions get terms with no extra agreement.** Section 5 of Apache-2.0 puts each
  contribution under the same licence unless the contributor says otherwise. The repository
  does not accept pull requests yet. When it does, it needs no CLA and no DCO.
- **Each contributor grants a patent licence.** A user who sues about a patent in the work
  loses that licence. Legal teams look for this before they approve a CI dependency.
- **The package no longer marks a licence.** Phase 22 made `packages/kzkt/` so that a reader
  can see the licence from the directory. The package stays for a different reason. The CLI
  ships the engine, and the engine must run with no app. The ESLint fence still holds that
  boundary.
- **A change of licence is free only now.** One author holds every commit. After the first
  outside contribution, a change needs the consent of each contributor.

## Alternatives considered

| Option                      | Why it lost                                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Keep the split from ADR-016 | AGPL protects a hosted product, and there is no hosted product to protect                                                         |
| MIT for everything          | Shorter and more familiar, but it has no patent grant and no terms for contributions. The engine would change licence for no gain |
| AGPL-3.0 for everything     | Legal teams block AGPL on a CLI in their pipeline, which is the reason ADR-016 gave the engine Apache                             |

## Implementation notes

The root `LICENSE` holds the Apache-2.0 text. The root `package.json` declares
`"license": "Apache-2.0"`. The README, `CLAUDE.md` and `docs/reference/strategic-ddd.md`
state one licence.

## References

- `ROADMAP.md`, "Make the repository public, after the audit points": the licence review
  that asked the question.
- `docs/roadmaps/22-the-engine-moves-into-a-package.md`: why the package exists.
