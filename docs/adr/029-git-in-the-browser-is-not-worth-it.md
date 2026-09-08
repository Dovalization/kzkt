---
status: superseded
superseded_by: "ADR-030"
date: 2026-08-26
deciders:
  - Guilherme Doval
related:
  - Phase 32
  - Phase 33
tags:
  - git
  - architecture
---

# ADR-029: Git in the browser is not worth its cost

## Context

Phase 32 put a real git in the browser: `isomorphic-git` over a POSIX filesystem on
IndexedDB, with objects, refs and an index.

This record asked whether that was worth what it cost, three phases later.

## Decision

It is not. Keep what ships, and do not deepen it.

## Consequences

- **Git's defining property is discarded at the only boundary the product has.**
  `push.ts` sends a `ReplayCommit`: a message, some file texts, some paths. **No git objects
  cross the wire.** `localOid` is not sent to the provider at all — it comes back so the
  local side can record what landed.
- **A replayed history gets new SHAs**, which `docs/roadmaps/32-the-working-tree.md` states plainly and
  accepts. An entire ref namespace exists to hold the second name. Its own comment says
  `refs/kzkt/remote/<branch>` stores an oid this repository does not have.
- **So content-addressing, the object store and the merkle DAG are a local data structure
  whose identity is thrown away at the wire.** That is the strongest single piece of
  evidence that git is doing less work here than its cost implies.

## Alternatives considered

| Option                          | Why it lost                                                                 |
| ------------------------------- | --------------------------------------------------------------------------- |
| Make the sha true               | Judged out of reach at the time. ADR-030 measured it and found otherwise    |
| Remove the browser git entirely | The working copy and the status view are real work that something has to do |

## References

- Superseded by ADR-030 the following day. The finding above is not wrong. The conclusion
  drawn from it was. The sha CAN be made true, which removes the objection rather than
  answering it.
