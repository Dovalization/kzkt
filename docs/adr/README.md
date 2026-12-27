# Architecture decision records

One decision per file. A record says what the project decided, why, and what it costs.

The convention matches the one already in use elsewhere, so a reader who knows those knows
these.

## What belongs here

A decision belongs here when it meets both tests:

1. **Somebody can reasonably choose otherwise.** A record with no alternative is a
   description, and a description belongs with the reference docs.
2. **The reasoning outlives the change.** If nobody will ask "why is it like this" in six
   months, the commit message is enough.

What does NOT belong here:

| Kind                            | Home               |
| ------------------------------- | ------------------ |
| How something works now         | the reference docs |
| What a phase shipped, and when  | `docs/roadmaps/`   |
| What is next, and in what order | `ROADMAP.md`       |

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
project reversed seven decisions on the record. Each reversal is worth more than the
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

`superseded_by: "ADR-005"` goes on the retired record. `supersedes: "ADR-001"` goes on
the one that replaces it. Write both, so the pair reads from either end. That pair is real:
Phase 1.5 added Postgres and Phase 36 removed it.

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

| #   | Decision                                                                     | Status                                    |
| --- | ---------------------------------------------------------------------------- | ----------------------------------------- |
| 001 | A server and an account, reversing "no backend in v1"                        | `superseded` by ADR-005                   |
| 002 | A square-on camera, reversing the pitched one                                | `accepted`                                |
| 003 | An account is required, and there is no signed-out mode                      | `superseded` by ADR-047                   |
| 004 | Drop the content hash, keep the canonical form                               | `accepted`                                |
| 005 | A design's home is a set of destinations, and zero is one of them            | `accepted`                                |
| 006 | The sizing claim is conditional, replacing "not a sizing tool"               | `accepted`                                |
| 007 | Real systems, not interview practice                                         | `accepted`                                |
| 008 | Seven archetypes, and numbers a reviewer can judge                           | `accepted`                                |
| 009 | What a design is, and how it changes                                         | `accepted`, in part superseded by ADR-050 |
| 010 | `solve()` is pure                                                            | `accepted`                                |
| 011 | `accepts` ranks, and never forbids                                           | `accepted`                                |
| 012 | The board never occludes the system, and never blocks the drawing            | `accepted`                                |
| 013 | Context boundaries are enforced by the linter, not by discipline             | `accepted`                                |
| 014 | An escape hatch waits until the corpus needs one                             | `accepted`                                |
| 015 | The registry is YAML for its prose, and not as a moat                        | `accepted`                                |
| 016 | Open everything, split-licensed                                              | `superseded` by ADR-041                   |
| 017 | The funnel is visual, and the gate is the moat                               | `accepted`                                |
| 018 | A breaker is a rule, because a clockless model cannot say "now"              | `accepted`, in part superseded by ADR-058 |
| 019 | The headline `system.p99` is a maximum over segments                         | `accepted`                                |
| 020 | Cost is dimensionless units, and the solver never sees a currency            | `accepted`                                |
| 021 | The board does not draw the document's own values                            | `accepted`                                |
| 022 | An edge's route lives in its own sidecar, keyed by edge id                   | `accepted`                                |
| 023 | The edit history is session-only                                             | `superseded` by ADR-024                   |
| 024 | The edit history is persisted                                                | `accepted`                                |
| 025 | The name is KZKT, read as "Kaskat"                                           | `accepted`                                |
| 026 | A share link opens without an account, and forking needs one                 | `superseded` by ADR-042                   |
| 027 | A node arrives with `replicas: 1`, whatever it is                            | `accepted`                                |
| 028 | Git is the substrate, and a design is a file in the user's repository        | `accepted`                                |
| 029 | Git in the browser is not worth its cost                                     | `superseded` by ADR-030                   |
| 030 | The sha can be made true, so the working copy becomes a real clone           | `accepted`                                |
| 031 | "Forge" is retired, and the word is Git provider                             | `accepted`                                |
| 032 | Identity is pluggable, and entitlement is somebody else's problem            | `accepted`                                |
| 033 | An advisory must not nag                                                     | `accepted`                                |
| 034 | The provider port is designed to the intersection                            | `accepted`                                |
| 035 | The command log is a tracked file, not git notes                             | `accepted`                                |
| 036 | UX as capability, not polish                                                 | `accepted`                                |
| 037 | The edge default is now fixed, and the router re-picks only what you release | `superseded` by ADR-039                   |
| 038 | A card cannot be dropped on another, and the refusal keeps it in hand        | `accepted`, in part superseded by ADR-044 |
| 039 | An end is yours or the board's, and a bend stays until you straighten it     | `accepted`                                |
| 040 | An import derives what its input shows, and marks each guess                 | `accepted`                                |
| 041 | One licence, Apache-2.0, for the whole repository                            | `accepted`                                |
| 042 | A public board that keeps nothing, with two ways in                          | `superseded` by ADR-046                   |
| 043 | The story suite runs on the Mac, before each push, and not in CI             | `superseded` by ADR-053                   |
| 044 | A card lands where the user points, when there is room                       | `accepted`                                |
| 045 | The headroom ladder is a plan of solves, and a pool of workers runs them     | `accepted`                                |
| 046 | A design starts with no account, and the tab keeps it until sign-in          | `superseded` by ADR-047                   |
| 047 | A design in this browser has two homes, and neither needs an account         | `accepted`                                |
| 048 | One field says who owns a thing, on nodes and on groups                      | `accepted`                                |
| 049 | A timeout fix reads the caller wait at 8×, and not the declared p99          | `accepted`, in part superseded by ADR-052 |
| 050 | A change of request classes is one undo step, with its edges                 | `accepted`                                |
| 051 | A refresh token is spent only where the cookie is written                    | `accepted`                                |
| 052 | A full target gets capacity, and not a timeout                               | `accepted`                                |
| 053 | CI runs every check, and a pull request runs what its change can reach       | `accepted`                                |
| 056 | An error is one object, and one function reads what was thrown               | `accepted`                                |
| 057 | The index on disk never names a file without its content                     | `accepted`                                |
| 058 | The breaker rule reads the threshold of the breaker                          | `accepted`                                |
| 059 | The app reads the rules that a project switches off                          | `proposed`                                |
