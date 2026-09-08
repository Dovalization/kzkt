# The sha can be made true — a spike record, 2026-08-27

**`docs/evidence/browser-git.md` says it cannot.** Its section 4 concludes: _"Making it real requires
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

## The four unknowns, measured — 2026-08-27, same day

The gate asked for these before deciding. Three came back stronger than expected and one came
back mixed.

### Push works, and the sha is the same number on both sides

The load-bearing one: if commits cannot be SENT as commits, everything above is fetch-only and
the fiction survives a push. They can.

```
git.push over smart-HTTP           1776 ms
local oid   25f65263b2e4382f41f8c3d68a5804a6e91139ce
GitHub has  25f65263b2e4382f41f8c3d68a5804a6e91139ce
```

Identical. Committed locally, pushed as a packfile, and the remote holds the same sha — which is
the whole of what `push.ts`'s `localOid → sha` correspondence exists to work around. The throwaway
branch was deleted after measuring.

### A designs repository does not get big enough to matter

`test-kzkt-repo` is 64 KB, and one small repository proves nothing about scale. So the shape was
modelled directly — a design-sized YAML edited once per commit, packed:

| Commits | Packed |
| ------- | ------ |
| 100     | 164 KB |
| 1,000   | 556 KB |
| 5,000   | 2.2 MB |

**Roughly 0.44 KB per commit** after the first. The 10 MB that would have ended this arrives at
about twenty thousand commits — and a commit here is a button press rather than an autosave, so a
team committing twenty designs a week reaches that in two decades. Five thousand is already a
decade of heavy use, at 2.2 MB, in an app that ships a WebGL renderer.

Measured with one design in the repository. Several designs share blobs and grow trees; nobody has
measured that, and it moves the constant rather than the shape.

### GitLab speaks the same protocol, which makes the port MORE of an intersection

```
GET https://gitlab.com/gitlab-org/gitlab-runner.git/info/refs?service=git-upload-pack
→ HTTP/2 200, application/x-git-upload-pack-advertisement
  (no access-control-* headers either)
```

Identical wire format, identical CORS problem, identical proxy answer. **This is the finding that
argues hardest for the change and was not on the list of reasons.** `GitProviderPort` claims to be
the intersection of two providers, and today that intersection is two REST APIs that differ in
every detail — pagination, error shapes, the 409-on-empty-repository trap, `createBranch` vs
`POST /git/refs`. The git protocol is the same protocol. Going real deletes adapter surface rather
than doubling it.

### Rate limits: mixed, and the honest reading is "unmeasurable"

The git protocol returns **no `X-RateLimit-*` headers at all**, where REST returns four:

```
smart-HTTP  x-github-request-id, x-github-edge-region   (and nothing else)
REST        X-Ratelimit-Limit: 5000, -Remaining, -Reset, -Resource
```

**This is not the good news it looks like.** The 500-an-hour budget that constrains pushing today
stops applying — but GitHub's secondary and abuse limits are undocumented and unheadered, so a
limit would be discovered by hitting it rather than by watching a counter approach zero. The
current design can see the wall; the proposed one cannot.

## What it would buy

Each of these is a thing the project currently pays for, works around, or writes a caveat about.

- **The sha becomes true.** `docs/evidence/browser-git.md`'s whole "retire the fiction" section becomes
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

## Recommendation, after measuring

**Go real.** The first version of this record recommended a gate rather than a build, on the
grounds that one small repository is thin evidence for a substrate swap. The gate asked for the
missing numbers and they arrived, and they point one way:

- push works and the sha matches, so this is not fetch-only
- size is a non-issue at any plausible scale
- GitLab is the same protocol, so the change SHRINKS the port rather than doubling it

**The strongest argument is that it is net-subtractive.** This does not add a capability. It
deletes the reasons several subsystems exist: `push.ts`'s replay loop, `forkPoint`,
`markCommitPushed`, the `localOid → sha` correspondence, `openWorkingCopy`'s snapshot seeding, the
synthetic root, and most of Phase 39.5. What replaces them is `clone`, `fetch` and `push` — three
calls to a library already in the bundle.

**What still argues against it, kept sharp rather than dismissed.** It is a rewrite of tested,
working code, done on a substrate that currently ships. The proxy is a security surface that needs
three guards before it is anything but an open relay. And rate limits become invisible: today the
app can watch a budget approach zero, and afterwards it would meet a wall without warning.

**None of those is a reason not to do it. They are the scope.** The proxy's three guards belong in
Step 0; the rewrite is the phase; the rate-limit blindness is a thing to instrument rather than a
thing to avoid.

## What would still change THIS answer

The first two entries here were the gate's questions and are now answered above. What is left:

- **A designs repository with many designs, not many commits.** The scaling was measured with one
  design in the repository. Several share blobs and grow trees; that moves the constant, and
  nobody has measured how much.
- **A secondary rate limit met in practice.** The protocol exposes no accounting, so this can only
  be discovered by use. If pushing turns out to be throttled harder than the REST budget it
  replaced, the trade inverts.
- **Offline becoming a goal.** It would strengthen this considerably — a real clone is the only
  version of this app that could work without the network, and `proxy.ts` gating every route is
  the reason that is not a goal today.
