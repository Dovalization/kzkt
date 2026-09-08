---
status: accepted
date: 2026-07-31
deciders:
  - Guilherme Doval
related:
  - Phase 1
tags:
  - product
  - ui
---

# ADR-036: UX as capability, not polish

## Context

"Better UX" was carried as a differentiator. It does not survive being asked what it buys.

**A UX advantage compounds with how often a tool is opened.** Linear beat Jira because
people live in Jira daily, so 5% less friction is worth thousands of hours. A candidate
opens a practice tool maybe ten times before an interview loop. Nobody switches from a free
tool that works to a smoother one they will use twice more.

## Decision

The defensible version is UX that **unlocks capability**.

Test every idea against one question: does this let somebody do something they could not, or
does it only feel nicer?

## Consequences

- **The examples are the argument.** A modal is not ugly, it stops you performing the core
  loop. Missing edge properties is not a rough edge, it means timeouts, retries and breakers
  cannot be expressed at all.
- **It is what makes ADR-012 a capability decision rather than a taste one.** The inspector
  is a sidebar because a modal covers the system the edit is meant to change, not because
  sidebars are nicer.
- **Five things were committed on this test**: edge properties, derivation on demand, the
  design diff, run history, and your own numbers.
- **ADR-007's pivot is what rescued it.** As a practice tool the argument fails on
  frequency. As a tool a team opens daily, frequency is on its side — so this supersedes
  "UX polish as differentiation" rather than merely disagreeing with it.

## Alternatives considered

| Option                              | Why it lost                                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------------------------- |
| UX polish as the differentiator     | Compounds with frequency, and a practice tool is opened ten times                            |
| Art direction as the differentiator | A prettier renderer does not beat a free product with the same mechanics and better pedagogy |
| Feature count                       | The competitor ships more features and is free                                               |
