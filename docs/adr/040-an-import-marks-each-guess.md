---
status: accepted
date: 2026-12-05
deciders:
  - Guilherme Doval
related:
  - Phase 57
  - ADR-006
tags:
  - import
  - provenance
  - format
---

# ADR-040: An import derives what its input shows, and marks each guess

## Context

Two importers make a design: one from Kubernetes manifests (Phase 8) and one from an
OpenTelemetry trace export (Phase 10). Each one must give a design that runs immediately
(invariant 6). So each one fills the parts that its input does not state.

The product audit ran both on the OpenTelemetry demo
(`docs/evidence/scope-product-audit.md`, step 4). It found that the importers filled those
parts in silence:

- The manifest import attached 2,000 rps that nobody gave. The board then read 100% errors
  for a system that runs (A50).
- It made a Redis fork an App Server, and nothing on the node said that the import chose a
  default (A53).
- It made each edge synchronous, and pointed each consumer at its broker (A52, A57).
- The trace import took the wait of a consumer as the service time of its service, and
  marked the figure as measured (A56).
- A figure that the user typed over a measured figure kept the mark of a measurement (A61).

ADR-006 makes the sizing claim for each figure, not for the tool. That claim holds only when
a user can see what each figure rests on. A guess that looks like a fact breaks the claim at
the first screen.

## Decision

An import writes three kinds of value, and `provenance` in the design file says which kind
each one is. A value that the input states has no mark, or the mark `measured` when it is a
measurement. A value that the tool computed from the input has the mark `derived`. A value
that the import chose because the input says nothing has the mark `assumed`. An edit by the
user removes the mark, because the value then rests on the user. The import also lists each
object and each span that it did not place, with the reason.

_(2026-12-24: the screen, the command line, the history and the commit message call a value with
the mark `assumed` "inferred". The key in the file does not change. "Assumed" on a screen is a
value that the user typed.)_

## Consequences

- `provenance.source` gains `assumed`, and the workload gains a `provenance` map. Both are
  format additions, so the format moves to `@6`.
- An import can still open a board from an incomplete input. The marks, and not a gate, tell
  the user what to check. Invariant 6 holds.
- The trace import leaves a span out of a service time only on a proven signal. So a stream
  that the export does not prove still reaches the figure. The preview names the operation
  that sets each p99, and the user makes the correction. The alternative drops a slow
  operation on a guess, and that makes a p99 too low, which is the unsafe direction.
- A manifest import marks many values. On the demo, 25 of 30 workloads have an unknown
  image, and each one gets the mark. The mark is in the inspector and in the preview, not on
  the card, so the board stays readable.
- Each command that writes a field must also remove the mark of that field. A new command
  that forgets this leaves a wrong mark, so a test covers each command.

## Alternatives considered

| Option                                              | Why it lost                                                                                                                                   |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Marks in the import preview only                    | The preview closes at "Save and open". The audit found each defect on the board, after the preview.                                           |
| A separate `assumed` list beside `provenance`       | Two mechanisms for one question. An edit must then clear two records.                                                                         |
| Ask the user to complete the import before it opens | Invariant 6 forbids a step that must come before a run.                                                                                       |
| Leave out a slow rare operation as a stream         | A real slow endpoint has the same shape. The p99 then reads lower than production, and ADR-006 loses a team at the first check.               |
| An import that writes no guess                      | A manifest states no rate and no call mode, so the design cannot run without them. A default with no mark is the defect that the audit found. |

## Implementation notes

- `packages/kzkt/src/primitives.ts` holds `Provenance`. `design/design.ts` and
  `simulation/workload.ts` both use it.
- `design/kubernetes-import/` and `design/otel-import/` write the marks.
  `design/import-result.ts` holds the list of what an import left out.
- `design/provenance.ts` removes a mark on an edit. The reducers in `design/commands.ts` and
  `design/edge-commands.ts` call it.

## References

- `docs/roadmaps/57-the-operators-first-picture.md`
- `docs/evidence/scope-product-audit.md`, "Decisions from the review, on 2026-09-14"
- `docs/reference/FORMAT.md` §5.5
