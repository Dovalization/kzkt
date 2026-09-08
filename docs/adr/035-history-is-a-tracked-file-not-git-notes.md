---
status: accepted
date: 2026-08-19
deciders:
  - Guilherme Doval
related:
  - Phase 16
  - Phase 19
tags:
  - git
  - persistence
---

# ADR-035: The command log is a tracked file, not git notes

## Context

ADR-024 persists a fine-grained command log. Under ADR-028 a design is a file in a
repository, so the log needs somewhere in git to live.

The first plan was `refs/notes/kzkt`, described as portable and surviving clones.

## Decision

Git log is the checkpoint history. The command log is a **tracked file** in `.kzkt/log/`,
committed like everything else.

## Consequences

**Every part of the notes plan was wrong, and it is worth recording which parts.**

| The claim                               | What is true                                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Portable, survives clones               | `refs/notes/*` is not in the default fetch refspec, so it does NOT survive a clone                        |
| Visible where the provider shows things | GitHub has not rendered notes since 2014 and exposes no notes API                                         |
| Works on both providers                 | GitLab has no notes support at all, so notes could never be in the intersection ADR-034 needs             |
| Cheap                                   | A notes write costs four or five extra requests per checkpoint, against a budget far smaller than assumed |

A tracked file beats it on all four:

- zero extra requests
- visible on both providers
- survives a clone unconditionally
- no shared ref for concurrent sessions to serialise on

- **A command log is semantic, which is why it survives translation at all.** Commands
  carry intent, so a checkpoint message can be pre-drafted from them.
- **The correction is the useful part.** Four claims, made together, none checked, all
  false. The plan read well because notes are the obvious place for metadata about a
  commit, and obvious is not the same as available.

## Alternatives considered

| Option                 | Why it lost                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `refs/notes/kzkt`      | Four claims for it, all false — see the table above                                      |
| A branch of its own    | A second ref for concurrent sessions to serialise on, and invisible in the provider's UI |
| Not committing the log | ADR-024 persists it because a shared document needs a record of who changed it           |
