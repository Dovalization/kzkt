---
status: accepted
supersedes: "ADR-003, ADR-046"
date: 2026-12-11
deciders:
  - Guilherme Doval
related:
  - Phase 72
  - Phase 70
  - Phase 71
  - Phase 36
tags:
  - auth
  - product
  - storage
---

# ADR-047: A design in this browser has two homes, and neither needs an account

## Context

ADR-003 required an account to keep a design. Its reason was two copies of one design that
drift: one in Postgres and one in the browser. Phase 36 removed Postgres, so that reason
stopped. A design in IndexedDB is now the one copy, and git reconciles it with its remote.

ADR-046 let a visitor work with no account, and kept the work in the session storage of the
tab. A closed tab lost the work. On 2026-12-11 the product owner decided that a visitor keeps
designs in this browser, as a signed-in user does.

The product owner also decided that a signed-in user's local designs are private. With no other
change, the two kinds of design share one IndexedDB origin. Anybody with the browser profile and
the developer tools can read that origin.

## Decision

This browser has two stores for designs. **"Shared in this browser"** is a store that anybody
with this browser profile can see, edit, copy, move and delete, signed in or not. Its address
is `/designs/local/public/<design>`, a visitor's designs go there, and scenario attempts go
there for everybody. **"My local designs"** is a store for each account, which opens only when
that account is signed in. Its address is `/designs/local/<login>/<design>`, and AES-GCM
encrypts its files at rest with a key that only a signed-in session gets. A clone of a remote
repository stays in the account's store, and a move to a remote goes through the account.

## Consequences

- **Invariant 12 keeps one half and drops the other.** It keeps "no Design data on a KZKT
  server". It drops "an account is required to keep anything". The storage test becomes:
  does storage keep Design data anywhere other than this browser or the remote that the
  design names?
- **"Public" means the shared store, always.** An account with the login `public` has the same
  address as the shared store, and the shared store wins. That account sees a short notice on
  its private routes. Nothing private is ever written to the shared store, and the product
  owner accepted this edge case.
- **The address names the login, and storage names the account id.** A login can change. A
  rename of the login changes the address, and an old link then answers 404. The designs stay,
  because the account id is the key of the store.
- **A design name is unique in one store.** The address has no repository segment, so two
  designs in one store cannot have one name. Before this record, nothing stopped two local
  designs with one name.
- **A visitor loads git.** The shared store is a git workspace, so a visitor loads
  isomorphic-git, LightningFS and the `buffer` polyfill, approximately 88 KB gzipped. The page
  loads them lazily, when a design opens or saves.
- **The encryption protects the private store from some readers and not from others.**

  | Reader                                                                   | Protected |
  | ------------------------------------------------------------------------ | --------- |
  | Another person on the same profile, signed out, with the developer tools | yes       |
  | Another account, signed in on the same profile                           | yes       |
  | A copy of the profile on disk, with no valid session                     | yes       |
  | Anybody with the signed-in session or its cookie                         | no        |
  | A browser extension or a page script, while the account is signed in     | no        |
  | Malware on the machine                                                   | no        |
  | The operator of the server, together with a copy of the profile          | no        |

- **The encryption covers content, not names.** It covers file contents, the git history and
  the commit authors. It does not cover repository ids, design names, branch names, or the
  number and size of files. The product owner accepted this.
- **The server derives every key, and it holds no data.** A route behind the session gives
  the key, derived with HKDF from `WORKSPACE_KEY_SECRET` and the account id. The server never
  stores a design.
- **A lost secret loses every private design.** If `WORKSPACE_KEY_SECRET` changes and the old
  value is gone, no browser can read its private designs again. A design pushed to a remote
  keeps its copy there. A separate secret is used because a leak of `AUTH_SECRET` is the usual
  reason to rotate it, and that rotation must not delete work.
- **A design with a remote passes through the server in transit.** The git proxy forwards
  each push and fetch to the Git provider. The packfile is plain git, and the server does not
  keep it. "No Design data on a KZKT server" is true for storage, not for transit.
- **The screen must not say more than this.** The screen calls the store "My local designs".
  No text calls it "secure".

## Alternatives considered

| Option                                                               | Why it lost                                                                  |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Keep the tab store of ADR-046                                        | A closed tab loses the work                                                  |
| One store for everybody on the profile                               | A signed-in user's work is on the list of each person who uses the profile   |
| A store keyed by the login                                           | A rename of the login makes its designs unreachable                          |
| A private store with no encryption                                   | "Private" is then a rule of the routes, and the developer tools read past it |
| A key derived from `AUTH_SECRET`                                     | A rotation after a leak makes every private design unreadable                |
| Encrypt the file names as well                                       | More work, and a slower list, to hide names that the product owner accepts   |
| A fallback address, such as `~public`, for an account named `public` | It handles an edge case that the product owner accepted                      |

## Implementation notes

`workspaceStoreName` names the shared store `kzkt-shared` and a private store
`kzkt-workspace-<account id>`. The shared name cannot be an account id. One wrapper over the
LightningFS API encrypts each file with AES-GCM, in `workspaceFilesystem`, so the git objects
get the same encryption. The first signed-in load encrypts an existing workspace in place.
The tab store of ADR-046 goes, and `/designs/unsaved/<name>` redirects to
`/designs/local/public/<name>`. Phase 72 builds this, in the steps of its record.

## References

- ADR-003: an account is required. This record supersedes it.
- ADR-046: the tab keeps a visitor's work. This record supersedes it.
- `docs/roadmaps/36-postgres-goes.md`: the phase that removed the reason for ADR-003.
