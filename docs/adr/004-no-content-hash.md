---
status: accepted
date: 2026-08-11
deciders:
  - Guilherme Doval
related:
  - Phase 15
tags:
  - schema
  - persistence
---

# ADR-004: Drop the content hash, keep the canonical form

## Context

A design carried a SHA-256 over its canonical semantic form, with `layout` excluded. The
hash had a `content_hash` column, a six-character badge in the design list, and a field on
`ShareBundle`.

Phase 15 is what surfaced it. Undo became an inverse command, and `removeNode`'s inverse
re-adds a node by appending. Under order-sensitive hashing, undoing a deletion produced a
design that behaved identically and identified differently.

The correct repair was a format change plus a migration that recomputes every stored hash.
That price is what prompted the question: who reads this hash, and what does it buy?

## Decision

Delete the hash. Keep `canonicalDesignForm`.

## Consequences

- **Three consumers, and only one was live.** The badge in the design list was the only
  thing that read a hash. `saveDesign` returned one that nothing read, and
  `ShareBundle.contentHash` was declared and never verified.
- **`updatedAt` covers what the badge showed**, because autosave only writes when the
  document actually changed.
- **The canonical form was never the hash's to keep.** The diff's `differs` and the solve
  cache key both used the form directly. Removing the hash took nothing from either.
- **The half that matters stays binding.** `layout` stays out of the canonical form, so
  moving a node must not change what a design compares as. Arrays of id-bearing elements
  are sorted there too, which Phase 15 needed the moment `removeNode`'s inverse began
  re-adding nodes by appending.
- **The cost, named rather than left implicit.** There is no longer a precise answer to
  "has this design changed since I last looked". `updatedAt` moves on a redundant dispatch
  that changes nothing semantically, where the hash did not. Nothing reads that answer
  today, so the lost precision costs nothing yet.
- **It comes back over the same form if a real consumer appears.** Deduping a fork, or
  verifying a share bundle, are the two that need it. This decision leaves
  `canonicalDesignForm` untouched, so the digest returns as an addition, not a migration.

## Alternatives considered

| Option                                 | Why it lost                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Keep the hash and verify `ShareBundle` | Builds the consumer the field was waiting for, to serve a badge that `updatedAt` already serves |
| Keep the column, drop the badge        | A column nothing reads is the thing being deleted                                               |

## References

- `packages/kzkt/src/design/canonical-form.ts` survives and is what the diff and the solve
  cache always used.
