# Scoping — browser-storage hazards in the workspace

Audit dated 2026-08-26, against `main` at `63e26c4`. Read-only; nothing was changed while
it ran. Seven claims came from an external research pass over **excerpts** of
`src/workspace/storage/`, not the full source — four of them turned out to be wrong or
already handled, which is the reason this file exists rather than the reason it does not.

Authority for the arc is `docs/evidence/git-native.md`; for a phase, its roadmap record.

---

## 1. Multi-tab writes can corrupt the workspace filesystem — **narrowed**

**Two tabs can reach one workspace.** `workspaceId` is `session.user.id`
(`src/app/workspace/page.tsx:48`, `src/app/workspace/[repositoryId]/page.tsx:51`) and
nothing guards a second tab. `repository-binding.ts:338` serialises writes within one
binding and cannot see another.

**The corruption half is refuted by the library.** `lightning-fs/src/DefaultBackend.js:31`
holds a cross-tab mutex — Web Locks where available, an IndexedDB lock otherwise —
acquired in `activate()` and released in `deactivate()`, and `activate()` reloads the
superblock from IndexedDB each time. Two tabs serialise at the filesystem layer and re-read
the tree per activation window. The "two caches of one disk" that `filesystem.ts:28-33`
warns about is a hazard the library already closes.

**What survives is a lost update.** `repository-binding.ts:473` writes the whole design
file from its own store, so tab B's next edit overwrites tab A's commit with a document
that predates it. And `commit()` (`workspace/storage/history.ts:50-70`) is a sequence, not
an atom: the lock releases 500 ms after the last operation (`PromisifiedFS.js:124`), so
contiguous operations hold it but a gap does not. Interleaved, one tab's commit becomes
unreferenced — objects survive, the ref moved.

**Belongs beside Phase 37**, which is already touching every git surface and is where "open
in another tab" would be drawn. Needs a product decision first: read-only second tab, warn,
or refuse to open.

## 2. `fs.flush()` is never called — **refuted**

Genuinely absent from `src/`, and already called for you twice in LightningFS 4.7.0:
`PromisifiedFS.js:122` debounce-saves the superblock after every mutating operation, and
`DefaultBackend.js:69-70` saves it under the mutex on deactivate. `flush()` **is**
`_saveSuperblock()` (`DefaultBackend.js:183`).

**The premise is wrong about the failure mode too.** `DefaultBackend.js:137-138` writes file
data to IndexedDB **before** the superblock, and the superblock is one atomic
`idb.set("!root", …)` (`IdbBackend.js:9`). A crash loses the last ≤500 ms of stat updates
and can never leave a superblock pointing at data that was never written. For git that is
benign — objects are content-addressed, and an unreferenced one is garbage.

The one unsafe ordering is `unlink`, which deletes data before the superblock save
(`DefaultBackend.js:141-146`). Nothing here unlinks except `forgetRepository`
(`workspace/storage/workspace.ts:136`), which is deleting the repository anyway.

The 4.7.0 README mentions neither `flush` nor ordering nor corruption. **The advice is real
and obsolete**, and anything citing it should cite `PromisifiedFS.js:122` and stop.

## 3. Safari's eviction is harsher than documented — **confirmed; fixed 2026-08-26**

The comment framed eviction as space pressure only. WebKit also deletes all script-writable
storage after seven days of Safari use without interacting with the site — a counter, not a
pressure — and the browser that returns the third state is Safari before 15.2, which is
exactly the one that runs it.

**The larger finding: `requestDurableStorage` had no caller.** Only the test referenced it,
so the denial reached nothing, while `docs/roadmaps/33-the-workspace.md:280` listed surfacing it as
shipped. **This is a defect against invariant 12**, which licenses browser durability on
that precise mechanism — "returns a refusal rather than swallowing it, and the UI has to say
so rather than let somebody discover it."

Fixed in `29f0542`: called where a local design is made, renamed to
`PersistentStorage = "granted" | "denied" | "unavailable"` after what the Storage Standard
says it is — `persist()` "requests permission to use the `persistent-storage` powerful
feature" — and the eviction comment now says which half a grant covers.

No PWA affordance exists (no manifest, no service worker). Home-screen install is exempt
from the seven-day counter and conflicts with nothing here, but it is a phase, not a patch.

## 4. "Wins on open" does not validate local integrity — **struck**

**Partial eviction is not expressible.** The Storage Standard: a bucket "must be cleared in
its entirety", and buckets are keyed by origin. Eviction is all-or-nothing.

What is left is smaller and worth one line. The open path swallows every error it could
learn from — `openWorkingCopy`'s guard is `commits(…, 1).length > 0`
(`working-copy.ts:140`) over a `log(…).catch(() => [])` (`history.ts:113`), with `blobsAt`
and `head` catching likewise. Each catch is well-argued for the state it was written for; the
sum is that **no path can distinguish "new" from "damaged."** Reaching that state needs a
torn write, which §2 shows the ordering mostly prevents. Not worth spending on.

## 5. Deletions are expressible on both providers — **confirmed, and nothing needs them**

The refusal is explicit at `src/git-provider/push.ts:74-83`. `designPath` is fixed at bind
time (`repository-binding.ts:223`), so changing a title does not move the file — renaming a
design is not a deletion — and no surface removes a design from a repository, in the app or
in `docs/roadmaps/37-the-git-surfaces.md`.

**Phase 38** is the first that plausibly needs it: a branch that removes a design has to
push that removal. Re-ask there.

## 6. Phase 39's merge must not cross the replay boundary — **refuted as stated**

The claim attributed to `docs/roadmaps/32-the-working-tree.md` the opposite of what it says. That file
(`:333-335`) says "a true merge base is exactly what a snapshot does not give";
`docs/roadmaps/33-the-workspace.md:299` says this phase's job "is to leave it a real base." Both are
defensible about different things and read together they contradict.

Reconciled 2026-08-26 in MILESTONE-33. Nothing in Phase 39's current scope implies a merge
— it is one row in the arc table (`GIT-NATIVE.md:360`) with no milestone doc — so the
discipline is not violated because there is nothing yet to violate it.

## 7. The VPN question is filed under the wrong heading — **confirmed; fixed 2026-08-26**

`GIT-NATIVE.md` stated "push is provider APIs, not the wire protocol" with a reason that is
**GitHub's CORS policy** and a conclusion written as a property of push in general. CORS on
a git endpoint is the server's own configuration, and a self-hosted GitLab, Gitea or Gogs is
configured by the customer's admin.

Where it bites: `docs/roadmaps/29.5-a-second-git-provider.md:293-299` leaves an enterprise GitLab behind a VPN
unreachable from a serverless function, and **the browser is inside that VPN while the
server is not**. The one deployment shape where the API path is hardest is the one where the
wire protocol is easiest. The arc foreclosed it by scoping, not by deciding. Narrowed, with
a cross-reference, in `GIT-NATIVE.md`.

---

## What was worth writing down

Four of the seven were wrong in ways a fuller read would have caught, and three of those
share a cause — **reasoning about `LightningFS` from its documentation rather than from the
vendored source**:

1. **`flush()` is automatic in 4.x.** Cite `PromisifiedFS.js:122`.
2. **LightningFS already holds a cross-tab lock.** `DefaultBackend.js:31`. Two independent
   claims assumed no such primitive existed; reading that line first would have reshaped
   both.
3. **IndexedDB eviction is whole-bucket.** "Partial eviction" is not a browser behaviour.
   Torn writes are the real source of partial loss and want a different mitigation.
4. **MILESTONE-32 and -33 disagreed about the merge base**, which is how a reader arrived at
   a confident claim about the wrong one.

The one that survived intact is the one nobody was looking for: a function with no caller,
in a codebase where a milestone said it shipped.
