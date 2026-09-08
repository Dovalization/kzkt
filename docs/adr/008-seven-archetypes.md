---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
tags:
  - engine
  - registry
  - extensibility
---

# ADR-008: Seven archetypes, and contributors set numbers rather than behaviour

## Context

A component registry can let a contributor describe a new kind of thing in two ways. It can
give them a language for behaviour, or it can give them a fixed set of behaviours and let
them supply numbers.

The first is more expressive. It also means a component file can express a system the
solver has never run.

## Decision

Seven archetypes: `client`, `proxy`, `service`, `datastore`, `cache`, `queue`, `stream`.

A contributor sets numbers. A contributor never writes behaviour. An eighth archetype is an
engine change, and it should be rare.

## Consequences

- **A component file cannot break the solver**, because it cannot describe anything the
  solver does not already do.
- **Review is possible.** A pull request that changes a number is reviewable. One that
  changes behaviour needs the reviewer to simulate it in their head.
- **The bar for an eighth is high and stated.** A component whose only identity is its
  default sliders is a re-skinned service. `serverless` is the one candidate that clears
  the bar. Its service time is bimodal and the mix depends on arrival rate, so no fixed
  number states it.
- **Two thirds of a competitor's 33 component kinds map onto these seven**, which is
  evidence the set is close to right rather than merely convenient.

## Alternatives considered

| Option                               | Why it lost                                                         |
| ------------------------------------ | ------------------------------------------------------------------- |
| An expression language on components | A component file could then describe a system the solver cannot run |
| One archetype with many flags        | The flags become the language, one step later                       |
| An archetype per real product        | 33 kinds, and two thirds of them differ only in their numbers       |

## References

- Invariant 9 in `CLAUDE.md` states the rule.
- The `Expr` escape hatch was asked for and declined at the Phase 2 gate. It stays removed,
  and reinstating it is one arm on `NumericValue`.
