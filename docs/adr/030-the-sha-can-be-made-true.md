---
status: accepted
supersedes: "ADR-029"
date: 2026-08-27
deciders:
  - Guilherme Doval
related:
  - Phase 39.5
tags:
  - git
  - architecture
---

# ADR-030: The sha can be made true, so the working copy becomes a real clone

## Context

ADR-029 found that no git objects cross the wire, so a replayed history gets new SHAs. It
concluded that git in the browser was not earning its cost.

The finding was right. It assumed the sha could not be made true. Four unknowns were
measured the following day.

## Decision

Go real. The working copy becomes a clone. `clone`, `fetch` and `push` replace the replay.

## Consequences

- **Push works, and the sha is the same number on both sides**, so this is not fetch-only.
- **A designs repository never gets big enough to matter** at any plausible scale.
- **GitLab speaks the same protocol**, which SHRINKS the provider port rather than doubling
  it. `GitProviderPort` went from eight methods to one. Seven were git operations wearing a
  provider's clothes.
- **The strongest argument is that it is net-subtractive.** It adds no capability. It
  deletes the reasons several subsystems exist:

  - `push.ts`'s replay loop
  - `forkPoint` and `markCommitPushed`
  - the `localOid` to sha correspondence
  - `openWorkingCopy`'s snapshot seeding, and the synthetic root

- **Three things argue against it, kept sharp rather than dismissed.** It is a rewrite of
  tested, working code on a substrate that ships. The proxy is a security surface, and it
  needs three guards before it is anything but an open relay. Rate limits also become
  invisible: today the app watches a budget approach zero, and afterwards it meets a wall
  with no warning.
- **None of those is a reason not to do it. They are the scope.** The proxy's guards belong
  in step 0. The rewrite is the phase. The rate-limit blindness is a thing to instrument
  rather than a thing to avoid.

## Alternatives considered

| Option                              | Why it lost                                                                                                                              |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Keep the replay, accept new SHAs    | Keeps every subsystem this deletes, to avoid a rewrite that shrinks the port                                                             |
| Gate the build behind more evidence | The first version of the spike recommended exactly that. The gate asked for four numbers, and they arrived the same day pointing one way |

## References

- Supersedes ADR-029. The evidence in that record stands. The conclusion drawn from it does
  not, and the pair is the reason both are kept.
