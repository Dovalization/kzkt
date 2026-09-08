---
status: accepted
date: 2026-08-19
deciders:
  - Guilherme Doval
related:
  - Phase 19
  - Phase 20
  - Phase 36
tags:
  - architecture
  - git
  - strategy
---

# ADR-028: Git is the substrate, and a design is a file in the user's repository

## Context

A design had to live somewhere, and it lived in Postgres. Collaboration, review and history
were three features to build.

A provider already has all three, and every engineer already knows them.

## Decision

**Designs are files in the user's own GitHub or GitLab repository.** The provider's
branches, pull requests and permissions ARE the branches, pull requests and permissions.

Everything migrates. No app-hosted mode survives. Postgres goes, and multiplayer goes with
it.

## Consequences

- **One concurrency model, and it is git's.** Presence, cursors, locks, the relay, the
  realtime route and Redis are deleted. It was live for nobody, since `REDIS_URL` was unset
  in production. The reconnect-replay machinery survives, repurposed as the
  branch-moved-externally refresh.
- **A design's durable home is its repository**, which is invariant 12's third and final
  form: no Design data on a KZKT server.
- **The CI gate becomes possible**, and ADR-017 records what it turned out to be — the moat
  rather than the door.
- **Deployment arrives as GitOps delegation.** A design change and a manifest patch in one
  pull request, and Argo or Flux converges. That is automatic deployment with zero
  credential custody.
- **The canvas comes before the provider.** A signed-in user reaches the board immediately,
  on a design that lives in the browser session until "Save to a repository" gives it a
  home. That needs no change to ADR-003, because its own test asks whether the tool works
  across a reload with no account, and both halves fail.
- **A KZKT-created repository costs a permission nobody should pay.** Creating needs
  `administration: write`, which every installer would see, including the majority who
  connect a repository they already have. A prefilled `github.com/new` with a
  `template_name` costs no permission and returns a repository with the gate already wired.

## Alternatives considered

| Option                                                                          | Why it lost                                                                                                        |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Git as a mental model over Postgres, with KZKT-built branches and pull requests | Full semantic power, no ecosystem reach                                                                            |
| The hybrid: a native engine with a git mirror                                   | Recommended and overruled. A mirror keeps two sources of truth, which is the sync-bug factory the substrate avoids |
| Keep multiplayer alongside branching                                            | Two answers to "what happens when two people edit". Figma-with-branching is the complicated hybrid                 |
| KZKT-hosted repositories for email-only users                                   | The muddiest ownership story, and it died with the magic link                                                      |
| Deploy with KZKT holding cloud credentials                                      | Deferred indefinitely. Revisit on real user pull, and only on the record                                           |

## References

- ADR-005 records what a design's home turned out to be: a set of destinations.
- ADR-029 and ADR-030 record whether the git in the browser had to be real.
