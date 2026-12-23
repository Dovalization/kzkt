---
status: accepted
date: 2026-12-19
deciders:
  - Guilherme Doval
related:
  - Phase 29
  - Phase 29.5
tags:
  - auth
  - git-provider
---

# ADR-051: A refresh token is spent only where the cookie is written

## Context

A connection to a Git provider keeps its credential in the session JWT. The `jwt` callback in
`src/shared/infra/auth.ts` refreshed a due credential on each call of `auth()`. A credential is
due 60 seconds before its access token expires.

GitHub and GitLab rotate the refresh token on use. After a refresh, the old refresh token and
the old access token stop working. The provider refuses a second refresh with the old token, and the app
reads a refusal as `revoked`. A revoked connection needs the user to connect again.

Two facts made this path lose the credential in normal use:

- **The new cookie did not reach the browser.** With no arguments, `auth()` in next-auth
  5.0.0-beta.32 drops the `Set-Cookie` of the session response. Server Components, Server
  Actions and route handlers all call it that way. A refresh there spent the refresh token and
  kept the new one nowhere.
- **Nothing stopped two refreshes with one token.** One page render calls `auth()` up to three
  times, and parallel requests call it again.

So a user who came back after the access token expired lost the connection. The first page
render spent the refresh token. The next refresh sent the used token, and the provider refused it. GitHub
user tokens last 8 hours, so this happens to a user who comes back the next day. The product
audit recorded it on 2026-09-12: the GitHub connection expired during a step.

## Decision

Only a request to the session endpoint, `/api/auth/session`, refreshes a credential, because
the Auth.js handler there writes the new cookie. `auth.ts` gives Auth.js its configuration as a
function of the request. Auth.js calls it with the request for its own handlers, and with no
request for `auth()`. So `canRefreshInRequest` can tell the two apart from code, and every other
read of the session leaves a due credential as it is. The browser asks the session endpoint
when `SessionWatch` mounts, when the tab becomes visible, and before each git operation. On one
server instance, the refreshes that hold the same refresh token share one exchange for 60
seconds.

## Consequences

- A refresh is kept. The new refresh token is in the cookie that the next request sends.
- A Server Component can see an access token that expired, until the browser asks the
  session endpoint. A page only reads which connections exist, so this changes nothing it shows.
- The git proxy reads the credential from the cookie. The browser asks the session endpoint
  before each git operation, so the proxy reads a fresh credential. This costs one request for
  each git operation.
- The shared exchange holds credentials in server memory for at most 60 seconds. They are not
  Design data, and nothing writes them to disk.
- **Two races stay.** Two server instances can refresh the same token at the same time, and only
  one wins. A request that started before a refresh can end after it, and the proxy then writes
  the old cookie back. Each needs two requests in one short window, where the old path lost the
  credential on the first page load. A store shared between instances closes both, and invariant
  12 rules out such a store.

## Alternatives considered

| Option                                        | Why it lost                                                                                                                              |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Refresh in the proxy, before the page renders | The proxy is built from `auth.config.ts` so that it does not reach the network on a schedule. That rule is in CLAUDE.md, under "Do not". |
| A wider refresh window only                   | A refresh that the browser never receives is still lost, however early it runs.                                                          |
| A per-instance lock only                      | It stops two refreshes in one process. It does not keep a refresh whose cookie is dropped.                                               |
| A server-side token store with a lock         | It closes both races that stay. It puts credentials on a KZKT server, which invariant 12 rules out.                                      |

## Implementation notes

- `src/shared/infra/session-read.ts`: `canRefreshInRequest` and `SESSION_READ_PATH`.
- `src/shared/infra/session-jwt.ts`: the `jwt` callback, moved out of `auth.ts`. Tests stub
  `auth.ts`, so a test cannot reach a rule there.
- `src/git-provider/storage/credential-exchange.ts`: the shared exchange, `SHARED_REFRESH_MS`.
- `src/workspace/storage/remote.ts`: `refreshSession`, before each git operation.
- `tests/git-provider/session-refresh.test.ts` proves the three claims: a render never calls the token
  endpoint, the next refresh sends the rotated token, and the app exchanges one token one time.

## References

- Auth.js, refresh token rotation: <https://authjs.dev/guides/refresh-token-rotation>
- `docs/evidence/scope-gitlab.md`, which named the need for a single-flight lock.
