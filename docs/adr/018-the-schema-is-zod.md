---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 0
  - Phase 3
tags:
  - schema
  - validation
---

# ADR-018: The schema is Zod, and it stops at the solver's output

## Context

Everything that enters the process from outside can be wrong: registry YAML, a design file,
a Server Action's input, a row from IndexedDB. Something has to check it.

The solver's output is different. Nothing parses it, and it is emitted per node per solve.

## Decision

Zod is canonical for anything parsed from outside the process. Below
`simulation/output.ts`, nothing is ever parsed, so those stay plain interfaces.

The schema and the inferred type share a name. No `Schema` suffix.

## Consequences

- **A plain interface erases at build time**, which keeps the solver free of a runtime
  import on its hottest path.
- **A rule the shape cannot express belongs on the schema as a check**, not in a test. It
  then fails at load, where a contributor sees it, rather than in CI.
- **A client is not a trust boundary.** Every Server Action re-parses what it was handed
  before it writes.
- **A malformed component file fails the build**, naming the file and the field. The
  registry validator that was once an open question is this, and nothing else.

## Alternatives considered

| Option                                    | Why it lost                                                                                        |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| TypeScript types alone                    | They erase. Nothing checks the YAML a contributor writes                                           |
| A separate validator library per boundary | Four vocabularies for one job                                                                      |
| Zod everywhere, output included           | A runtime parse per node per solve, on the hot path, for data nothing outside the process produced |

## References

- Invariant on the trust boundary in `CLAUDE.md`, under Conventions.
