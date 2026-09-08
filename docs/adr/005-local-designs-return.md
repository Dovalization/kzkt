---
status: accepted
supersedes: "ADR-001"
date: 2026-08-20
deciders:
  - Guilherme Doval
related:
  - Phase 31
  - Phase 36
tags:
  - persistence
  - git
---

# ADR-005: A design's home is a set of destinations, and zero is one of them

## Context

ADR-003 removed the signed-out canvas, and IndexedDB went with it. The stated rule was
that a design has no durable home in the browser.

A different question then arrived during a conversation about something else. What is a
design's home during a move from GitHub to GitLab, with both live until the cutover?

## Decision

A design's home is not a repository. It is a SET of destinations, and one concept runs from
zero to many:

| Destinations    | What it is            | Git's own equivalent  |
| --------------- | --------------------- | --------------------- |
| 0               | a local design        | `git init`, no remote |
| 1 origin        | the normal case       | one remote            |
| 1 and N mirrors | a migration in flight | multiple remotes      |

**Origin is the design's identity and the save. Mirrors receive the same commits and are
best-effort.** A mirror write is fast-forward-only. If somebody committed directly to a
mirror, stop the mirroring and say so. Do not force-push.

Zero destinations then needs no special pleading. It is a repository with no remote.

## Consequences

- **Durable local designs return, for a signed-in user.** ADR-003 is untouched: an
  account is still required for everything, and Phase 26 took the last exemption away.
- **Phase 9's strongest objection survives being restated, and this answers it.** That
  argument was never about IndexedDB. It was that a local path and a cloud path are two
  things that must stay in sync. Phase 19 made a design a set of FILES. A remote design and
  a local one are now the same document, the same parser and the same canonical form. The
  only difference is whether a commit gets pushed. There is no second representation and no
  second loader, which is where the bug lived.
- **Dual writes are not atomic**, so something has to be the truth. Making every save as
  reliable as your least reliable Git provider is the wrong trade during a migration. That
  is exactly when the new provider is the one you trust least.
- **The first run is good again**, because the alternative puts an OAuth consent screen in
  front of the canvas.
- **A cost, named rather than left implicit.** Invariant 12's v3 wording was silent about
  the browser and would have permitted this by accident. It was decided by statement
  instead.

## Alternatives considered

| Option                               | Why it lost                                                 |
| ------------------------------------ | ----------------------------------------------------------- |
| Keep the ban and require a remote    | Puts an OAuth screen in front of a first canvas             |
| Mirror writes are atomic with origin | Makes every save as reliable as the least reliable provider |
| Force-push a diverged mirror         | Destroys work somebody committed directly                   |

## References

- `src/workspace/storage/filesystem.ts` is a POSIX filesystem over IndexedDB.
- Supersedes ADR-001 in part. Phase 36 removed Postgres and the container. The server
  stayed. The database did not.
