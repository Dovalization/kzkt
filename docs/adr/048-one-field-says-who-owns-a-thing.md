---
status: accepted
date: 2026-12-11
deciders:
  - Guilherme Doval
related:
  - Phase 6
  - Phase 61
tags:
  - format
  - product
---

# ADR-048: One field says who owns a thing, on nodes and on groups

## Context

A design had two ways to say who owns a thing, and nothing kept the two in step.

- **The field `owners`.** A node can list its owners. The first version of the schema had
  this field, and a design file writes it.
- **The group tag `ownership`.** A group with this tag marks a team boundary. The tag is one
  of the four that the board suggests for a group. The rule
  `ownership.crosses-into-datastore` reads it: an edge that leaves one such group and lands
  on a datastore in another gets a finding.

Phase 6 kept both and did not reconcile them. No real design used either, so a choice
between ownership on a node and ownership on a group had no evidence. `CLAUDE.md` kept the
question in "Open, deliberately".

The two disagree in a way that a user can see. A node can name one team in `owners` and sit
in a group that marks another team. The rule reads the group and not the node, so the rule and the node
can give two answers to one question.

The product owner settled the question on 2026-12-11, in the naming interview of the Design
context.

## Decision

One field, `owners`, says who owns a thing, on a node and on a group. A node with no
`owners` takes the owners of the nearest group around it that names owners. The group tag
`ownership` goes. The format `kzkt/design@1` does not have it, and the conversion to that format
moves each tag into the `owners` of its group. The
rule `ownership.crosses-into-datastore` reads `owners`: an edge crosses an ownership
boundary when the owners of its two ends are different.

Clarified 2026-12-11: _different_ means that the two ends share no owner. Two ends with no owners do not cross.

## Consequences

- **One answer to "who owns this".** The rule and the inspector read the same field, so a
  finding agrees with what the user typed.
- **A design file changes.** A file that uses the tag `ownership` changes when `kzkt fmt`
  converts it to `kzkt/design@1`. FORMAT.md §8 gives the steps of the conversion.
- **The conversion must name an owner that the tag did not name.** The tag said "this group
  is a team" and did not say which team. The conversion takes the label of the group as the
  owner. A group with no label gets its id. The report of the conversion names each group
  that it filled, so that a user can correct the owner in the inspector. The product owner
  agreed to this on 2026-12-11.
- **The rule needs an engine change.** Today the rule matches `crossesGroup: ownership`.
  It needs a condition on `owners`, which the matcher does not have yet. Until that lands,
  the rule reads the tag, and the conversion must not run before the rule can read the field.
- **Groups gain a field.** A group had a label, tags and members. It now also has `owners`,
  and the inspector shows it for a group as it does for a node.
- **`CLAUDE.md` changes in a later step of Phase 61.** Its "Open, deliberately" entry on `Group.tags` and
  `NodeInstance.owners` closes. This record is the decision, and the entry points to it.

## Alternatives considered

| Option                                       | Why it lost                                                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Keep both, and leave them apart              | The rule and the node give two answers to one question, and a user cannot tell which one the finding read          |
| The tag only, and remove `owners` from nodes | A tag says that a group is a team, and not which team. A node outside each group could not say who owns it         |
| `owners` on nodes only, and remove the tag   | A team boundary would need the same owner on each node. A group is how the board marks a set of nodes as one thing |

## Implementation notes

- `packages/kzkt/src/design/design.ts` holds `owners` on a node, and `SUGGESTED_GROUP_TAGS`
  holds the tag.
- `packages/kzkt/registry/rules/ownership-crosses-into-datastore.yaml` holds the rule.
- `packages/kzkt/src/design/format/migrate.ts` holds the chain of migrations.
- `docs/reference/GLOSSARY.md`, the Design section, holds the term and its rename row.

## References

- `docs/roadmaps/06-group-authoring.md`, which kept both and said why.
- `docs/reference/FORMAT.md` §8, the rules for a format version.
