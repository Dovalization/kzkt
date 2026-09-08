---
status: accepted
date: 2026-08-19
deciders:
  - Guilherme Doval
related:
  - Phase 30
  - Phase 43
tags:
  - git
  - architecture
---

# ADR-034: The provider port is designed to the intersection

## Context

Two Git providers have to sit behind one interface. GitHub's API and GitLab's differ in
every detail: pagination, error shapes, the 409 on an empty repository, `createBranch`
against `POST /git/refs`.

An interface shaped like the first provider cannot be implemented by the second.

## Decision

**Design to the intersection, and decorate per provider.** The port carries what both can
do. Anything one provider offers alone — GitHub check annotations, GitLab code-quality
artifacts — is a decoration above it.

Two consequences of that, both load-bearing:

- **The write primitive is `commit({ branch, changes })`.** Never blobs, then trees, then
  refs. GitHub's Git Data API can write git objects one at a time. **GitLab has no
  object-write API at all.** Plumbing must not leak above the port, or the second adapter
  cannot implement the first one's interface.
- **A repository is `{ gitProvider, projectPath }`, not `{ owner, repo }`.** GitLab projects
  nest arbitrarily deep, so a two-part identifier is a GitHub assumption. Phase 29.5 added
  the third part: no provider host is a constant. GitHub Enterprise Server and
  self-managed GitLab are the norm for the customers who pay.

## Consequences

- **The second adapter was sized L and built as S.** Designing to the intersection before
  the second provider existed is why.
- **ADR-030 shrank the port from eight methods to one**, and this is why it could. Seven
  were git operations wearing a provider's clothes. The git protocol IS the intersection,
  identical on both. `listRepositories` survives, because which repositories
  an installation grants is not a git concept and no amount of cloning answers it.
- **The test for anything proposed on the port is one question: can git answer it?** If yes,
  it belongs in the workspace, and putting it on the port means writing it twice.

## Alternatives considered

| Option                                         | Why it lost                                                                                    |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Shape the port like GitHub, adapt GitLab to it | GitLab has no object-write API, so the adapter cannot be written                               |
| A union port, with capability flags            | Every caller then branches on the provider, which is the adapter's job done in the wrong place |
| One provider only                              | The customers who pay self-host, and self-hosting is disproportionately GitLab                 |
