---
status: accepted
date: 2026-08-31
deciders:
  - Guilherme Doval
related:
  - Phase 46
tags:
  - solver
  - product
  - claims
---

# ADR-006: The sizing claim is conditional, replacing "not a sizing tool"

## Context

The first page said this:

> Good enough to find single points of failure, retry storms and impossible latency
> budgets. Not good enough to say twelve instances or fourteen — and the UI must never
> imply otherwise.

It is retired because it stopped describing the tool, not because the caution behind it was
wrong.

**The evidence is that it had already stopped being true.** Three things landed in the two
days before this record. Somebody corrected the capacity formula from 48% wrong to 4%
wrong on a worked example. `retriedWaitMs` was rebuilt against simulation, and its reported mean error fell
from 8.0% to 2.0%. The write multiplier was proven to be exactly the busiest replica's
occupancy, to twelve decimal places. And `resolveFix` computes the smallest replica count
that clears a finding — which IS the "twelve or fourteen" answer, shipped, with a search
behind it.

Every capacity number already carries a `confidence` tier from a four-value enum whose top
entry is `benchmarked`. That is the apparatus of a tool that expects somebody to check it.
Nobody corrects a 2x error for reasoning purposes.

## Decision

**KZKT sizes to the accuracy of the numbers it is given.** On registry defaults it reasons —
ratios, orderings, what gives way first — and none of those need an accurate absolute.
Supply measured figures and the same arithmetic sizes.

The mechanism that says which is which was already in the schema, and nothing read it.
`provenance: { source: "measured" | "derived" }` sits on a node's params. Both importers
write it. The solver reads it now.

## Consequences

- **The accuracy chain has two halves.** Conflating them is what made the original
  disclaimer look necessary. These are measured in single-digit percent:

  - propagation, fan-out and hit-rate absorption
  - write amplification and the fixed point
  - the log-normal fit and the retry convolution

  The INPUTS are `rule_of_thumb` figures for a generic component. They can be an order of
  magnitude off for any real deployment. The arithmetic was never the limit. The defaults
  are.

- **The claim is per-figure rather than a global mode.** A design where somebody measured
  the store and guessed the app server can size the store.
- **It was sequenced behind three numbers**, each measured rather than suspected, and all
  three landed before the claim changed. A network hop was priced at zero. `costUnits` did
  not move with load. The p50 was overstated by the M/M/1 factor.
- **The rule that governed the old claim is unchanged.** Do not let the UI imply more than
  the model says. Overclaiming loses an engineering team permanently, the first time they
  check a number against reality. That argument got sharper when the disclaimer went, not
  weaker.
- **What is still wrong stays on the record.** `docs/reference/MODEL.md` §8 is the live
  list. At wide parallelism the p50 is understated by 2 to 8 percent. That is the first
  number in the model known to err in the unsafe direction.

## Alternatives considered

| Option                          | Why it lost                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Keep the disclaimer             | It described a tool that no longer existed, and a false modesty is still a false claim                            |
| Drop it and say nothing         | The defaults really can be an order of magnitude off, and a reader has no way to know which figures were measured |
| A global "accurate mode" toggle | A design is measured in parts. A mode makes the reader assert something about every figure at once                |

## References

- `docs/reference/MODEL.md` is canonical for what the solver models, and its §8 lists what
  is known to be wrong.
- ADR-002 is the other reversal that was decided with its cost stated rather than hidden.
