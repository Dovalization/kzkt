---
status: accepted
date: 2026-08-07
deciders:
  - Guilherme Doval
related:
  - Phase 3
tags:
  - registry
  - strategy
---

# ADR-015: The registry is YAML for its prose, and not as a moat

## Context

Rules and components ship as YAML. Two claims justified that.

**Registry as moat:** declarative files let a contributor extend the tool without touching
the engine. The corpus then grows faster than another project can copy it.

**Schema as standard:** other tooling adopts the file format, and the format becomes the
thing people build on.

Three phases of evidence arrived.

## Decision

Drop both claims. Keep the YAML, on a justification that does not depend on a contributor
ever existing:

- `message` and `explain` are prose
- the corpus holds them to an editorial standard
- YAML is a better place to write and review prose than a TypeScript string literal

## Consequences

- **Zero rules were ever added as pure data.** Every rule shipped needed an engine change
  to be expressible:

  - Phase 3 widened `NodePredicate` from one field to six, because the rule language could
    see less than the user could
  - the second math audit added `NodeState.skewPenalty`, so `datastore.hot-partition` could
    say what it meant
  - `cache.on-write-path` needed `EdgePredicate.carriesKind`, `RuleContext.segmentKinds` and
    `segmentKindsFrom`

- **Schema-as-standard was always the weaker claim.** Registry-as-moat needed strangers to
  contribute files. Schema-as-standard needed strangers to adopt the format in tooling of
  their own. That is a higher bar, and it presupposes traction nothing here has. It was
  never put to a corpus test the way `Expr` and `Matcher.path` were.
- **It was closed rather than re-asked at twenty rules.** The 2026-08-02 gate left it open
  pending more evidence. Three phases at zero pure-data rules IS the evidence, and waiting
  for seventeen more delays saying so without changing the answer.
- **No future effort goes toward making the registry friendly to strangers.** No public
  contribution guide, no schema export, no contribution CLI.
- **ADR-008 is untouched.** Contributors set numbers and never behaviour is a safety and
  reviewability call, and it does not depend on who contributes.

## Alternatives considered

| Option                                     | Why it lost                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| Keep the moat claim, wait for twenty rules | Three phases at zero is the answer. Seventeen more would confirm it later            |
| Move rules into TypeScript                 | The prose is the reason for YAML, and a string literal is a worse place to review it |
| Publish the schema and court adopters      | The higher bar of the two claims, and it presupposes traction that does not exist    |

## References

- ADR-017 records a different moat, and it survives: the CI gate.
