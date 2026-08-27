# The sha can be made true — a spike record, 2026-08-27

**`docs/BROWSER-GIT.md` says it cannot.** Its section 4 concludes: _"Making it real requires
objects the browser cannot obtain. **The sha cannot be made true within this architecture.**"_ —
and that sentence is load-bearing. It is what turned "keep it, retire the fiction" from a
preference into "the only available answer", and it is the reason Phase 39 is a two-design
comparison rather than a merge.

**This record falsifies the clause, not the measurement.** Everything BROWSER-GIT measured is
still true. What changed is the phrase "within this architecture".

## What the original got right, re-measured today

Both findings reproduce exactly.

**Smart-HTTP is not CORS-readable.** Against `Dovalization/test-kzkt-repo`, authenticated, with an
`Origin` header:

```
GET https://github.com/Dovalization/test-kzkt-repo.git/info/refs?service=git-upload-pack
→ HTTP/2 200
  content-type: application/x-git-upload-pack-advertisement
  (no access-control-* headers of any kind)
```

**And it speaks a different auth dialect than the REST API**, which is a detail the original did
not have and anyone attempting this needs:

| Header                                        | Result                        |
| --------------------------------------------- | ----------------------------- |
| `Authorization: Bearer <token>`               | `401 invalid credentials`     |
| `Authorization: Basic x-access-token:<token>` | `200`, full ref advertisement |

The same token. Bearer is the REST API's dialect; git wants Basic.

## What has changed since — the clause, not the fact

The original's objection to a proxy, in full:

> A browser cannot read packfiles from github.com without a CORS proxy — **which is a server, in
> the path of every design read, and Phase 36 deleted every server this project had.**

**Phase 36 deleted the DATABASE.** Next is a server, it was never deleted, and it is already in
the path of every repository-backed design read: `openAtBranch` calls `openDesign` server-side on
every page load, and every push goes through a Server Action carrying the same token a proxy would
carry. The architectural objection was to introducing a server. There is no introduction left to
make.

That is the whole of what moved. It is not a new capability or a changed provider — it is that a
sentence written when the project had just deleted its infrastructure stayed true in wording and
stopped being true in substance.

## Measured, end to end

A ~60-line Next route handler at `app/api/git/[...path]` forwarding to `https://<host>/<rest>`
with Basic auth from the session's connection, and `isomorphic-git` pointed at it via
`corsProxy: "/api/git"` — which builds `${corsProxy}/${url without scheme}`, exactly the route's
shape.

| Where                                          | Result                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| Node, direct to GitHub                         | clone in **1221 ms**                                              |
| **Browser, through the proxy, into IndexedDB** | clone in **1068 ms**                                              |
| `main`                                         | `e2a266e556a7b3ed950574e5dbf134052572730b` — **GitHub's own sha** |
| Branches                                       | `HEAD`, `main`, `sale-prep-2026`, `try-a-smaller-client-tier`     |
| History                                        | real, 76 commits, back through the pre-migration ones             |
| Whole repository on disk                       | **64 KB**                                                         |

The spike was deleted after measuring. It is reproducible from this document.

## What it would buy

Each of these is a thing the project currently pays for, works around, or writes a caveat about.

- **The sha becomes true.** `docs/BROWSER-GIT.md`'s whole "retire the fiction" section becomes
  unnecessary rather than satisfied.
- **A merge base exists**, which is the trigger BROWSER-GIT itself named: _"If Phase 39 fetches
  enough of the remote to have a shared ancestor, the object model starts doing work nothing else
  can."_ Phase 39 shipped without one — deliberately, and the milestone says so — so the object
  model is currently carrying `packObjects` and little else.
- **Push stops being a replay.** `push.ts` exists because commits cannot be sent as commits; it
  replays them one REST write at a time against a budget of **500 requests an hour**. A packfile
  is one exchange. `forkPoint`, `replayCommits`, `markCommitPushed` and the whole
  `localOid → sha` correspondence are machinery that exists only because of the API boundary.
- **Remote branches come for free.** Phase 39.5 exists to hand-build what a fetch gives in one
  call, and its "a branch checked out this way tracks nothing" caveat disappears rather than being
  documented.
- **Fewer round trips per open, not more.** Opening a design today is `readFile` + `readHead`,
  plus `listRepositories` for the default branch, plus `listRemoteBranches` — before any sync.

## What it would cost, honestly

- **Every git operation flows through our server.** Bandwidth and latency in a path that currently
  hits GitHub directly from the server for reads. 64 KB per clone for this repository; a real
  designs repository with hundreds of commits is bigger, and nobody has measured one.
- **A proxy is a security surface.** The spike had no host allow-list, no rate limit, and no size
  cap — a route that forwards a credential to a host named in the URL is an open relay until each
  of those exists. `connectionByHost` is a real constraint (a host nobody connected has no token)
  but it is one, not three.
- **It is a substrate change, not an addition.** Doing this properly means the working copy is a
  real clone: `openWorkingCopy`'s snapshot seeding, the synthetic root, and the replay push all
  go. That is the rewrite BROWSER-GIT's "replace the object model" row costed — in the opposite
  direction. Half-doing it leaves two models.
- **Rate limits change character rather than disappearing.** The git protocol is not the REST
  budget, and nobody here has measured what GitHub applies to it.

## Recommendation

**Re-open the substrate question, with this record as the evidence, and decide it at a gate.**
Not "build it" — the costs above are real and the third is a rewrite.

But the decision that stands today rests on a sentence this record falsifies, and the trigger
BROWSER-GIT set for itself has fired: Phase 39 needed a merge base, did not have one, and shipped
a comparison instead. That is exactly the condition it said would change the answer.

## What would change THIS answer

- **A designs repository whose clone is not small.** 64 KB is the whole argument for "cheap". Ten
  megabytes of history would end it.
- **A second provider.** GitLab's smart-HTTP and auth dialect are unmeasured, and the port's claim
  to be an intersection would have to survive it.
- **Offline becoming a goal.** It would strengthen this considerably — a real clone is the only
  version of this app that could work without the network, and `proxy.ts` gating every route is
  the reason that is not a goal today.
