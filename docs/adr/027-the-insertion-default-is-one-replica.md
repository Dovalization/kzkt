---
status: accepted
date: 2026-08-19
deciders:
  - Guilherme Doval
related:
  - Phase 3
tags:
  - registry
  - board
---

# ADR-027: A node arrives with `replicas: 1`, whatever it is

## Context

Dropping a Postgres onto the board gives it one replica. A real one rarely has one, so the
board immediately raises a single-point-of-failure finding about a design nobody has
finished.

A registry-declared default per component would fix that.

## Decision

It stays 1, for everything.

## Consequences

- **A design says exactly what was declared, and nothing that was not.** That is the whole
  argument, and it is an honesty argument rather than an ergonomic one.
- **The better ergonomics lost on purpose.** A declared default of 3 is as arbitrary as 1,
  only less often wrong. It also writes a number the user did not choose into their
  document, which ADR-009 forbids for defaults generally.
- **The cost is accepted and stated.** A fresh design carries findings that are artefacts of
  the default. Phase 3's SPOF rule is about stores rather than replica counts partly for
  that reason.

## Alternatives considered

| Option                                            | Why it lost                                                                 |
| ------------------------------------------------- | --------------------------------------------------------------------------- |
| A registry default per component                  | 3 is as arbitrary as 1, and it writes a number the user did not choose      |
| Suppress the SPOF finding until a node is touched | Hides a real finding on the grounds that the reader might not have meant it |
| Prompt for a replica count on insertion           | A configure-before-you-can-run step, which the product forbids              |
