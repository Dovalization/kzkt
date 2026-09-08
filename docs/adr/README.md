# Architecture decision records

One decision per file. A record says what the project decided, why, and what it costs.

The convention matches the one already in use elsewhere in the vault, so a reader who
knows those knows these.

## What belongs here

A decision belongs here when it meets both tests:

1. **Somebody can reasonably choose otherwise.** A record with no alternative is a
   description, and a description belongs in `docs/reference/`.
2. **The reasoning outlives the change.** If nobody will ask "why is it like this" in six
   months, the commit message is enough.

What does NOT belong here:

| Kind                            | Home              |
| ------------------------------- | ----------------- |
| How something works now         | `docs/reference/` |
| What a phase shipped, and when  | `docs/roadmaps/`  |
| What is next, and in what order | `ROADMAP.md`      |

## Naming

`NNN-kebab-slug.md`. The number follows the order in which somebody RECORDS a decision,
not the order in which they take it. Never reuse a number, and let a retired record keep
the number it has.

Cite a record by its id — `ADR-007` — and never by its path. An id survives a move.

## Status

| Status       | Meaning                                                 |
| ------------ | ------------------------------------------------------- |
| `proposed`   | Written down, not yet agreed                            |
| `accepted`   | In force                                                |
| `superseded` | A later record replaces it. `superseded_by` names which |

**Never delete a superseded record, and never edit one into agreement.** It is the
evidence that somebody asked the question before, and the reason the answer changed. This
project reversed six decisions on the record. Each reversal is worth more than the
decision it replaced.

## Frontmatter

```yaml
---
status: accepted
date: 2026-09-08
deciders:
  - Guilherme Doval
related:
  - Phase 47
tags:
  - board
  - accessibility
---
```

`superseded_by: "ADR-031"` goes on the retired record. `supersedes: "ADR-004"` goes on
the one that replaces it. Write both, so the pair reads from either end.

## Sections

`TEMPLATE.md` has them. In order: **Context**, **Decision**, **Consequences**,
**Alternatives considered**, **Implementation notes**, **References**.

Only the first three are required. A record with no alternatives fails test 1 above.

## Writing

House style is ASD-STE100 Simplified Technical English, en-GB spelling. The
`simplifying-technical-english` skill has the rules and a checker.

**Consequences includes the costs.** A record that lists only benefits is advocacy. This
project's strongest records name the price. Drop-at-the-pointer went with the dock. The
p50 is understated by 2 to 8 percent. A fresh design carries findings that are artefacts
of a default.

## Index

| #   | Decision                                                             | Status                  |
| --- | -------------------------------------------------------------------- | ----------------------- |
| 001 | A server and an account, reversing "no backend in v1"                | `superseded` by ADR-005 |
| 002 | A square-on camera, reversing the pitched one                        | `accepted`              |
| 003 | An account is required, and there is no signed-out mode              | `accepted`              |
| 004 | Drop the content hash, keep the canonical form                       | `accepted`              |
| 005 | A design's home is a set of destinations, and zero is one of them    | `accepted`              |
| 006 | The sizing claim is conditional, replacing "not a sizing tool"       | `accepted`              |
| 007 | Real systems, not interview practice                                 | `accepted`              |
| 008 | Seven archetypes, and contributors set numbers rather than behaviour | `accepted`              |
| 009 | Load propagates as a per-segment vector, from the first commit       | `accepted`              |
| 010 | `solve()` is pure                                                    | `accepted`              |
| 011 | Design params are sparse, and the workload is not part of the design | `accepted`              |
| 012 | All mutations are serialisable commands                              | `accepted`              |
| 013 | `accepts` ranks, and never forbids                                   | `accepted`              |
| 014 | The inspector is a selection-driven sidebar, never a modal           | `accepted`              |
| 015 | Drag from a port is the primary way to add a node                    | `accepted`              |
| 016 | Every capacity number carries a confidence tier                      | `accepted`              |
| 017 | Context boundaries are enforced by the linter, not by discipline     | `accepted`              |
| 018 | The schema is Zod, and it stops at the solver's output               | `accepted`              |
