---
status: accepted
date: 2026-08-20
deciders:
  - Guilherme Doval
related:
  - Phase 29
  - Phase 29.5
tags:
  - naming
  - git
---

# ADR-031: "Forge" is retired, and the word is Git provider

## Context

**Forge** is the term of art for GitHub, GitLab, Gitea and their kind. It is precise, and it
is insider jargon: a reader who has not met it cannot guess it.

This arc's own documents are the first thing somebody reads.

## Decision

`GitProvider` in code, "Git provider" in prose. Spelled as two words joined, never bare.

## Consequences

- **The bare word is the hazard, and it is the load-bearing half.** Auth.js already owns
  "provider". GitHub, an OIDC issuer and the developer bypass are all providers to it, and
  `account.provider` is a field this code reads.
- **The two vocabularies overlap on GitHub and nowhere else.** GitLab is a Git provider
  nobody signs in with here. An identity provider is a sign-in provider with no repositories
  behind it. So ours is always `gitProvider`, Auth.js's is always `authProviderId`, and a
  bare `provider` variable appears nowhere.
- **The overlap is a mechanism as well as a hazard.** An Auth.js provider id that parses as
  a `GitProvider` is one. That is how `signInConnection` decides, without keeping a list of
  names in step with the provider list.
- **Milestone documents written before this keep the old word, deliberately.** They are the
  record of what was decided when, and rewriting them would make the record say something it
  did not. Read "forge" there as "Git provider".

## Alternatives considered

| Option             | Why it lost                                                         |
| ------------------ | ------------------------------------------------------------------- |
| Keep "forge"       | Insider jargon, in the documents a newcomer reads first             |
| A bare `provider`  | Collides with Auth.js on the one vendor both vocabularies name      |
| "Host" or "remote" | A remote is a git concept already in use, and a host is the machine |
