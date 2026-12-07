---
status: superseded
superseded_by: "ADR-005"
date: 2026-08-01
deciders:
  - Guilherme Doval
related:
  - Phase 1.5
tags:
  - architecture
  - auth
  - persistence
---

# ADR-001: A server and an account, reversing "no backend in v1"

## Context

Phase 0 chose Vite and no server. The product was a browser-only canvas, and the argument
was that it needs nothing else to answer its own question.

Phase 1 exists to answer one question: is it fun to watch a database saturate? That
question does not need a server.

## Decision

Replace Vite with Next.js. Add GitHub sign-in and Postgres. Land it before Phase 1 step 2. Step 2 is the
persistence step, and persistence is the one piece worth building once against the real
target.

## Consequences

- **The driver was career, not product.** A browser-only canvas demonstrates frontend and
  architecture reasoning. It demonstrates no backend, no auth and no data layer. The
  project also inherited Vite from the reference canvas it started from, rather than choosing it.
- **It cost the differentiated bet a weekend.** Phase 1's question stayed unanswered while
  this landed. Decided with that understood.
- **The account requirement stayed out of the way.** Had the migration required a login to
  draw a box, it was the wrong trade at any career value. That constraint became
  ADR-003 two weeks later, in the opposite direction.

## Alternatives considered

| Option                           | Why it lost                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| Stay on Vite through Phase 1     | Persistence would be built twice, and the second build is the one that counts           |
| Add the server after Phase 1     | Same, one phase later                                                                   |
| Next.js with no auth or database | The career reason for the change was the data layer, so half the change buys none of it |

## References

- Superseded in part by ADR-005. Phase 36 removed Postgres and the container with it. The
  server stayed. The database did not.
