---
status: accepted
date: 2026-08-23
deciders:
  - Guilherme Doval
related:
  - Phase 44
tags:
  - strategy
  - positioning
---

# ADR-017: The funnel is visual, and the gate is the moat

## Context

The arc record said "findings as CI is the wedge — the one thing no adjacent tool can copy
without building a solver first".

The second half is true, and it is why the gate matters. The first half describes how
somebody would ARRIVE, and as an account of arrival it does not survive contact with a
stranger.

The reason is concrete rather than a matter of taste. **`kzkt check` on a repository with
no designs in it reports nothing.** The gate acts on designs, so it is worthless until a
design exists, and nothing about installing a CLI produces the first one. An entry point
that is inert on every repository that has not adopted the tool cannot cause adoption.

## Decision

The wedge is the picture. An engineer meets a canvas with traffic running through it, as a
video or a screenshot or a recording. In one glance they understand that this is a system
design tool. That understanding is available before any install, any account and any
repository.

| Step     | What happens                                                    |
| -------- | --------------------------------------------------------------- |
| Discover | a moving picture of a system saturating. No install, no account |
| Try      | the hosted canvas. Build something, turn the traffic up         |
| Keep     | save it to a repository. Now there is a design                  |
| Defend   | `kzkt check` in CI, so it cannot silently get worse             |

**The gate is the moat, not the door.** It makes the tool hard to leave and hard to copy,
and both are properties you want acting on somebody already inside.

## Consequences

- **Nothing about the engineering changes.** The CLI, the licence split and the
  open-sourcing argument all stand. What changes is what gets built and said FIRST, and
  where effort goes when the two compete.
- **The app may stay behind a login.** Discovery is public, use is not. A sign-in wall does
  not stop a video being watched.
- **Three consequences were named and all three settled at Phase 44.** The first was
  settled by being disproved. The claim that the board must draw an edge's declared fields
  produced a chip that is not shipping. 25 of the corpus's 29 `fanout` declarations are
  `1`, so it said nothing on 86% of edges. The rule that fires on it already states the
  fact, with its repair attached.
- **The rule that replaced it is sharper.** Anything worth seeing on an edge already raises
  a rule.
- **A gate nobody can attribute is a gate nobody trusts**, so `kzkt check` pins the engine
  and registry versions in its output. A CI failure is then attributable to our rule changes
  or to their design changes, and never ambiguously either. Rule and solver changes become
  semver events, which promotes the existing sign-off discipline to a contract.

## Alternatives considered

| Option                        | Why it lost                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------- |
| The CI gate as the wedge      | `kzkt check` reports nothing on a repository with no designs. It cannot cause the adoption it depends on |
| A public canvas with no login | Discovery does not need it. A video is watchable by a stranger                                           |
| Lead with the file format     | A format is not a picture, and nobody adopts one before they want the tool                               |

## References

- ADR-015 dropped the registry as a moat. This records the moat that survives.
