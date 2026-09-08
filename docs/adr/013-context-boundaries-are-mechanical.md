---
status: accepted
date: 2026-08-05
deciders:
  - Guilherme Doval
related:
  - Phase 22
tags:
  - architecture
  - ddd
---

# ADR-013: Context boundaries are enforced by the linter, not by discipline

## Context

A layered codebase states its boundaries in a document and trusts everybody to honour them.
The reference implementation this project borrows its structure from does exactly that. As
a result its document reaches its renderer, so nothing can mutate it headlessly or test it
without Pixi.

A boundary nothing checks is a boundary that holds until somebody is in a hurry.

## Decision

Every bounded context is pure except at four named seams: `storage/`, `interaction/`,
`store.ts` and `cache.ts`. `render/` takes a resolved view state and reaches for nothing.

ESLint enforces it, over packages as well as folders.

## Consequences

- **The fence marks the impure side by exclusion**, for two reasons. The pure side is the
  overwhelming majority. It also fails closed: a new file dropped in a context is fenced by
  default, and it has to earn its way out.
- **It forbids packages as well as folders.** A context may not reach `react`, `pixi.js`,
  `zustand` or `node:*`. `zod` is the one exception, because the schema is Zod.
- **That half was missing for three phases and nothing had tested it**, which is the
  argument for the rule making its own argument.
- **Two boundaries live in a script instead**, because the linter structurally cannot see
  them. Both depend on file content rather than on paths: a server component that imports
  `@/render`, and a server-only module with no marker.
- **When a glob's subject stops existing, the rule is deleted.** `engine/**` and `store/**`
  went the moment their folders did. A glob that matches nothing enforces nothing, silently.

## Alternatives considered

| Option                                   | Why it lost                                                             |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| State the boundaries in a document       | The reference implementation did, and its document reaches its renderer |
| A `domain/` folder marking the pure side | Fails open. Anything outside it is silently unguarded                   |
| Separate packages per context            | Real enforcement, and a build graph for a codebase one person edits     |

## References

- `eslint.config.ts` holds the fence.
- `docs/reference/strategic-ddd.md` names the contexts.
