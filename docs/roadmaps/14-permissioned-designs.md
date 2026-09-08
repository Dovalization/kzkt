# Phase 14 — Permissioned designs, and sharing to an account

**Closed 2026-08-10. Every step done, including the two-account verification.**

**Goal:** a design stops being strictly single-owner. The same `/designs/[id]` URL becomes a
shared document: per-person viewer/editor roles, a visibility setting for anyone holding the
link, and a viewer who can open and run a design but not change it. Not a second route, not
an encoded payload — the owner's URL, opened by someone else.

**Entry gate: passed.** Phase 13 closed 2026-08-08. This one comes off `ROADMAP.md`'s "Not
scheduled" list, where it read "Sharing a design _to_ an account, as opposed to via a link" —
the only entry there that named this exact axis.

---

## Status

| Step                                                                     | State                  |
| ------------------------------------------------------------------------ | ---------------------- |
| 0. Production database, and the deploy that caught a stale Prisma client | done                   |
| 1. Schema — `visibility`, `publicRole`, `DesignCollaborator`             | done                   |
| 2. `designRoleFor`, and the widened storage access queries               | done                   |
| 3. Server Actions — invite, remove, set visibility                       | done                   |
| 4. Resend invite email, with a console fallback                          | done                   |
| 5. A read-only store, and the toast that reports a rejected edit         | done                   |
| 6. `SharePanel`, and the workspace chrome it needed                      | done                   |
| 7. Two-account manual verification                                       | done                   |
| 8. `.env.example`                                                        | done, alongside step 9 |
| 9. Magic-link sign-in, so step 7 needs no second GitHub account          | done                   |

976 tests, up from 948 at the phase's start. Six new files under `tests/`:
`permissions.test.ts` (7 cases, pure), `db/accounts.db.test.ts`, `db/designs.db.test.ts`
(the widened access queries against a real database), `components/share-panel.test.tsx`,
`components/design-provider.test.tsx`, and the read-only half of `design-store.test.ts`.

**Step 9 was not in the plan, and it exists because step 7 was stuck.** Verifying the
permission model needs a second account, and requiring a second _GitHub_ account to get one
made the last acceptance criterion needlessly expensive. Auth.js gains a second provider —
a magic link over Resend, reusing the transport step 4 already built. The `VerificationToken`
model the adapter needs was already in the schema from the Auth.js scaffold, so there is no
migration.

Two details worth keeping:

- **The provider is declared in `auth.ts`, never in `auth.config.ts`.** An email provider
  needs an adapter to store its token, and Auth.js throws `MissingAdapter` when it finds one
  without. `proxy.ts` builds its own Auth.js instance from the edge-safe config, which has no
  adapter on purpose — declaring the provider there would take the middleware down on every
  request rather than failing at build.
- **Unconfigured Resend is a working setup, not a broken one.** `email.ts` already logged
  invites to the console when the keys are absent; the magic link takes the same branch, and
  for it the console _is_ the delivery mechanism. Signing in as a second account locally
  needs no mail server, no key, and no second GitHub account.

**Step 7, run 2026-08-10 against two real sessions.** `localhost` and `127.0.0.1` are
different cookie hosts, so one dev server holds two independent sessions — no second browser
profile, and with step 9 in place no second GitHub account either. The second account signed
in by magic link read off the dev console. Five assertions, each confirmed in the server log
and in Postgres rather than only on screen:

| Account state          | Result                                                                |
| ---------------------- | --------------------------------------------------------------------- |
| Signed in, not invited | `404` — not 403, not a redirect                                       |
| Invited as `viewer`    | Board renders and simulates; "View only" badge; no `SharePanel`       |
| Viewer edits a node    | Rejected, error toast, `replicas` unchanged, nothing written          |
| Promoted to `editor`   | Same edit succeeds, `replicas: 2` reaches Postgres, `SharePanel` back |
| Collaborator removed   | `404` again on the next load                                          |

Two things the run turned up. Re-inviting an existing collaborator with a different role
**upserts** rather than erroring, which is what makes "promote to editor" possible at all —
there is no separate role-change control, and this is the flow standing in for one. And a
viewer is still shown the `−`/`+` replica stepper on a node's face: harmless, since the store
rejects the command, but it is an affordance whose only outcome is a refusal. Noted rather
than fixed — see the open item at the foot of this doc.

---

## What was already true, which changed the shape of this phase

**`design/storage/designs.ts` needed no restructuring — only wider `where` clauses.** Every
function already took a `userId` and filtered by it, and single-row writes already used
`updateMany`/`deleteMany` so the ownership filter and the write are one statement. That
shape is what made this phase small: a role check is a longer `OR`, not a new access layer.
The one thing added is `writableBy(userId)`, factored out once a fourth caller needed the
identical three-branch `OR` — owner, editor-role collaborator, or a public link whose
ceiling is `"editor"`.

**404-never-403 was already the convention**, and it survives unchanged. `getDesign`
returning `null` for "not yours" and "does not exist" is what makes an unscoped
`getDesignAccess` safe to hand back: the role check that follows has not run yet, but
nothing observable has been returned either.

**There is no registry-snapshot problem to solve.** A recipient resolves a design against
the same live `CLIENT_REGISTRY` the owner does, because the registry is bundled into the
client (invariant 12). A shared design does not need a pinned copy of the component
definitions it references.

**Phase 9 already settled the _other_ sharing axis, and this phase is not it.**
`docs/roadmaps/09-account-required.md` recorded that viewing a `ShareBundle` link never requires an account
while forking one into your own does. That is still unbuilt, and still correct. This phase
is the account-to-account axis, which is a different question with a different answer:
here, viewing does require an account unless the owner sets `visibility: "public"`.

---

## The path not taken, recorded because it looked reasonable at the time

Realtime collaboration was scoped first as a **self-hosted Python service**, and the chain
that followed is worth writing down because every link in it was locally sensible.

A self-hosted service cannot reach a Vercel-managed Postgres without a stable egress IP, so
Postgres moved onto a VPS. A Python service cannot verify an Auth.js session without
reimplementing its JWE format, so Auth.js was to be replaced with custom OAuth. Next.js then
followed onto the same VPS to keep the deployment coherent. Four infrastructure decisions,
each one existing only to support the one before it.

Undoing the root decision collapsed the rest of the chain at once. What was actually being
proposed was one person maintaining an auth implementation, a database, two deploy targets
and a new service in a second language — indefinitely, for a capability a managed provider
already sells. Nothing about hosting changed in the end: Next.js stays on Vercel, Postgres
stays managed, Auth.js stays.

The reason this belongs in the doc rather than in a commit message: correctly reaching for a
managed service instead of building one is a judgment call that looks like laziness in a
diff and like sense in a paragraph. It also means the permission model below is entirely
independent of which realtime provider Phase 15 picks — it never depended on that choice,
and the detour never touched it.

---

## The schema, and permissions decided without a database

1. **Schema.** `Design` gains `visibility` (`private` | `restricted` | `public`, defaulting
   to `private`) and a nullable `publicRole`, meaningless unless `visibility` is `public`.
   `DesignCollaborator` is a join row — `designId`, `userId`, `role` — with
   `@@unique([designId, userId])` so a person cannot hold two roles on one design, and
   `@@index([userId])` for "designs shared with me". Both foreign keys cascade on delete.
2. **`design/storage/permissions.ts` is pure and DB-free.** `designRoleFor(userId, design,
collaborators)` returns `"owner" | "editor" | "viewer" | null` and touches no database, so
   every branch is a unit test rather than an integration test. It returns the caller's
   _ceiling_ rather than two booleans, because `editor` is a strict superset of `viewer`
   everywhere it is consumed — which the schema's own doc comment on `CollaboratorRole`
   states, so the type follows the schema rather than inventing a second model of the same
   thing.
3. **`getDesign`'s `where` gains an `OR`** across owner, any-role collaborator, and
   `visibility: "public"` — one query still, still `null` on no access.
   `saveDesign`/`setVisibility`/`addCollaborator`/`removeCollaborator` share `writableBy`.
   **`deleteDesign` stays owner-only**, narrower than the rest.
4. **Server Actions** — `inviteCollaborator`, `removeCollaborator`, `setDesignVisibility` —
   re-parse their inputs with Zod and re-derive the caller's role through the same
   `designRoleFor` the page used. A client is not a trust boundary; the panel hiding a
   control is a courtesy, and the action refusing it is the gate.
5. **The invite email goes through Resend**, reusing a domain already verified for a sibling
   project, and falls back to a console log when `RESEND_API_KEY` is absent so local dev
   never needs a real key. `email.ts` HTML-escapes the design title and the inviter's name:
   both are user-authored strings landing inside raw HTML that an email client will render,
   which is markup injection in exactly the way it would be in a browser.
6. **`shared/infra/accounts.ts` is its own file rather than part of `auth.ts`.** Every test
   project aliases `@/shared/infra/auth` to a stub, because importing the real module pulls
   in `next-auth`, which resolves `next/server` through an export condition only Next's
   bundler sets up. An email→user lookup living there would have been silently untestable —
   which is what happened first, and is why the file exists.
7. **A read-only design is the same board with `dispatch` disabled, not a second rendering
   path.** `createDesignStore` takes `readOnly`, and `dispatch`/`undo`/`redo`/`setWorkload`
   return without touching the document. The store _describes_ the rejection rather than
   acting on it — `readOnlyRejection` carries the attempted action's label and a monotonic
   `occurrence` — so it stays driveable with no React and no toast library mounted at all.
   `DesignProvider` is the single place that turns a rejection into something a person sees.
8. **`SharePanel` is a centered Dialog**, deliberately not the Popover convention
   `traffic-control.tsx` and `findings-summary.tsx` follow. Those two are adjusted _while
   watching the board react_, which is why they hover beside it; sharing says nothing about
   the canvas. Its shape borrows from the Google Docs share dialog: the title names the
   design, "People with access" lists the owner and every collaborator with an avatar and a
   role, "General access" is one dropdown with the current choice described beneath it
   rather than three stacked radios, and the footer carries Copy link.

   **Visibility is a draft until Save.** The first version committed on the radio's change
   event, which made a misclick on "Public" instantly a live public link — the exact mistake
   this surface most needs to not make easy. Inviting and removing still commit immediately,
   because each already has its own button; the control that needed a confirm step was the
   one that acted on mere selection.

   Every outcome reports through a toast, success and failure alike, with one exception:
   a clipboard refusal is logged to the console and not shown, since it is nothing the
   reader did and the link is in the address bar regardless.

9. **The account controls moved out of the inspector into a page header**, and the inspector
   became a collapsible `Sidebar`. Both are consequences of the phase rather than its
   subject: a "View only" badge and a `SharePanel` need somewhere to live that does not
   vanish when the inspector is collapsed.

---

## Decisions confirmed at the gate

| Question                                                | Landed                                                                                              | Reasoning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inviting an email with no account                       | **Confirmed: it fails with a clear message.** No pending-invite row, no resolve-on-first-sign-in.   | `User.email` is already `@unique`, so the lookup is one query. A pending-invite table plus a hook into the sign-in callback is a second mechanism serving a case that cannot arise yet — there are no external users. Adding it later is additive and touches nothing built here.                                                                                                                                                                                                                                                                                      |
| Who can delete a design                                 | **Confirmed: the owner alone**, unlike every other mutation.                                        | An editor can change every field of a design, and the history timeline makes that recoverable within a session. Removing the row is not recoverable by anything. Recorded as an assumption in the plan and kept deliberately, not by omission — `deleteDesign`'s own doc comment says so where someone would go to change it.                                                                                                                                                                                                                                          |
| Self-hosted realtime, or a managed provider             | **Confirmed: managed.** No hosting changes at all.                                                  | See "The path not taken" above. The permission model does not depend on the answer either way.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Whether permissions ship before realtime                | **Confirmed: yes, and they did.**                                                                   | Independently valuable — a shared read-only design is useful with no presence layer at all — and it means Phase 15 builds on a permission model that has already been exercised rather than on one invented alongside it.                                                                                                                                                                                                                                                                                                                                              |
| A viewer's board: same path, or a second one            | **Confirmed: the same path, with `dispatch` disabled.**                                             | Invariant 6 says every design is always simulable and incompleteness never removes availability; a viewer running the simulation exactly as an editor does is that invariant applied to people rather than to documents. A separate read-only renderer would also be a second thing to keep in step with every future board change.                                                                                                                                                                                                                                    |
| The inspector: `Sidebar`, or a backdrop-less `Sheet`    | **Confirmed: `Sidebar`.** `Sheet` is still used — it is what `Sidebar`'s own mobile branch renders. | `SheetContent` portals unconditionally, so it cannot be a child of `.workspace`'s grid — and that grid membership is what gives the panel the board's exact vertical band with neither the traffic bar's height nor the timeline's written down anywhere, and what makes it `absolute` rather than viewport-`fixed`. Modality is not the obstacle (`modal={false}` exists); the portal is. Escape-to-dismiss would also collide with Escape meaning "cancel the selection" on a canvas, and `Sidebar` supplies cookie-persisted open state and Cmd/Ctrl+B for nothing. |
| `SharePanel`: Popover, like its neighbours, or a Dialog | **Confirmed: a centered Dialog**, and visibility commits on Save rather than on change.             | The Popover convention exists for controls you adjust while watching the board respond, which sharing is not. It is also the one surface where a misclick grants a stranger write access — modal is the honest shape, and a Save step means selecting "Public" is a statement of intent rather than an accident. `CLAUDE.md`'s no-modal rule is about node properties, for that same watch-the-board reason, and does not reach this.                                                                                                                                  |
| Whether the panel displaces or overlays the board       | **Confirmed: overlays.**                                                                            | A width change resizes the Pixi surface and redraws every node, so a panel that displaces makes opening the inspector cost a full re-render of the board. Overlaying costs nothing and the board keeps its full width in both states.                                                                                                                                                                                                                                                                                                                                  |

---

## Done when

- A design's owner can invite someone by email as a viewer or an editor, change either
  role, remove them, and set the design private, restricted, or public with a role for
  anyone holding the link.
- An invited viewer opens the owner's URL, sees the board, runs the simulation, and cannot
  change the document — with an explanation rather than a control that silently does
  nothing.
- An invited editor can change and save the design; only the owner can delete it.
- An uninvited account gets 404, never 403, on a private or restricted design.
- Every Server Action re-parses its input and re-derives the caller's role, rather than
  trusting what the client sent.
- An invite sends a real email when Resend is configured and logs to the console when it is
  not, so a fresh clone needs no key.
- `pnpm check` is green. ✅
- Every step in Status is closed. ✅

## Left open, deliberately

- **A viewer is shown edit affordances that can only refuse.** The `−`/`+` replica stepper
  draws on a node's face regardless of role, and the store rejects the command behind it.
  Safe, and worse than either alternative would be to guess at: hiding every affordance
  means the board renders differently per role, which is the second rendering path the gate
  table ruled out; leaving it means a control that exists only to say no. Wants a decision
  rather than a patch, so it is written down instead of quietly changed.
- **Changing a role is a re-invite.** `addCollaborator` upserts, so inviting an existing
  collaborator at a different role promotes or demotes them. It works and it is tested, but
  the panel offers no control that says so — a reader has to discover it.

## Explicitly out of scope

- **Presence, cursors, node locking and command relay.** The whole realtime half — Phase 15.
  Nothing here anticipates it beyond not making it harder.
- **Pending invites for an email with no account.** See the gate table.
- **Share links.** Still the `ShareBundle` schema and nothing else, exactly as Phase 9 left
  it. A different axis with a different, already-recorded answer.
- **CRDT or any merge strategy.** Unchanged: there is deliberately no CRDT, and Phase 15's
  single-active-editor lock is a narrowing of that stance rather than a reversal of it.
- **Team accounts, org ownership, billing.** "Team mode and the ownership layer" stays
  unscheduled. This phase gives a _design_ collaborators; it does not give the product
  teams.
- **Any change to the solver, the rules, or the registry.** As with Phase 9, this phase is
  persistence, authorisation and chrome.

## From the devlog

Written as the phase happened, absorbed whole.

### Phase 14 — Permissioned designs, and sharing to an account

Off the "Not scheduled" list, where it read "Sharing a design _to_ an account, as opposed to
via a link" — the only entry there naming this axis. A design stops being single-owner: the
same `/designs/[id]` URL opens for an invited viewer or editor, and for anyone at all once
its owner makes it public.

#### An infrastructure chain that was scoped in full and then deleted

The realtime half was planned first, as a self-hosted Python service. What followed is worth
writing down because every link in it was locally sensible.

A self-hosted service cannot reach a managed Postgres without a stable egress IP, so
Postgres was to move onto a VPS. It cannot verify an Auth.js session without reimplementing
its JWE format, so Auth.js was to be replaced with custom OAuth. Next.js then followed onto
the same box to keep the deployment coherent. Four infrastructure decisions, each existing
only to support the one before it.

Undoing the root collapsed all of them at once. What was actually on the table was one
person maintaining an auth implementation, a database, two deploy targets and a service in a
second language, indefinitely, for a capability a managed provider already sells. Nothing
about hosting changed in the end — Next.js on Vercel, Postgres managed, Auth.js intact. The
permission model never depended on the answer either way, which is the tell that the whole
chain was orthogonal to the phase.

#### The storage layer needed no restructuring, which is why the phase was small

`design/storage/designs.ts` already took a `userId` in every function and filtered on it,
and already used `updateMany`/`deleteMany` so the ownership filter and the write are one
statement. A role check is therefore a longer `OR`, not a new access layer. The one addition
is `writableBy(userId)`, factored out once a fourth caller needed the identical three
branches.

`deleteDesign` deliberately does not use it. An editor can change every field of a design
and the history timeline makes that recoverable; removing the row is recoverable by nothing.

The authorization itself is pure — `designRoleFor` takes the design's owner/visibility/
publicRole and the caller's collaborator row, touches no database, and returns the caller's
ceiling rather than two booleans, because `editor` is a strict superset of `viewer`
everywhere it is consumed. Every branch is a unit test rather than an integration test.

#### A read-only board is the same board

`createDesignStore` takes `readOnly`, and `dispatch`/`undo`/`redo`/`setWorkload` return
without touching the document. The store _describes_ the rejection rather than acting on it
— `readOnlyRejection` carries the attempted action and a monotonic `seq` — so it stays
driveable with no React and no toast library mounted at all. `DesignProvider` is the single
place that decides what a rejection looks like.

No second rendering path. Invariant 6 says incompleteness lowers confidence and never
availability; a viewer running the simulation exactly as an editor does is that invariant
applied to people instead of documents. A separate read-only renderer would also be a second
thing to keep in step with every future board change.

#### The chrome was not the goal and took the most iterations

A "View only" badge and a share control need somewhere to live that does not vanish when the
inspector is collapsed, so the account controls left the inspector's top strip for a page
header, and the inspector became a collapsible `Sidebar`. It **overlays** the board rather
than displacing it: a width change resizes the Pixi surface and redraws every node, so a
panel that displaces makes opening the inspector cost a full re-render.

It shares the board's grid cell, which is what gives it the board's exact vertical band with
neither the traffic bar's height nor the timeline's written down anywhere. Placement had to
become explicit on every `.workspace` child in the process — with the panel claiming the
board's cell, an auto-placed board finds it taken and silently opens a second column.

A backdrop-less `Sheet` was considered for the same job and declined. Modality is not the
obstacle (`modal={false}` exists); the portal is. `SheetContent` portals unconditionally, so
it cannot be a grid child at all, and everything above depends on it being one.

#### The registry overwrite that broke every separator in the app

Installing shadcn primitives through the real CLI rather than hand-porting them was the
right call and cost two regressions worth recording. `tooltip.tsx` lost the
`anchor`/`disableAnchorTracking`/`arrowClassName` props this app had added on top of it —
caught immediately by typecheck, since four virtual-anchor call sites over the canvas depend
on them.

`separator.tsx` was the quiet one. The registry version keys on `data-horizontal:`; Base UI
1.6.0's `Separator` declares no custom style-hook mapping, so its state reaches the DOM as
`data-orientation="horizontal"` and the shorthand matches nothing. Not a rule that looks
wrong — a rule with no height. Every separator in the application became a zero-height div,
in the inspector, the legend popover and everywhere else, and nothing failed: not typecheck,
not lint, not 971 tests. It surfaced only as "the separators need some work" while looking
at the share panel.

#### The last acceptance criterion was stuck, so the phase grew a feature

Verifying the permission model needs a second account, and requiring a second _GitHub_
account made that needlessly expensive. Auth.js gained a magic-link provider over Resend,
reusing the transport the collaborator invite already had. `VerificationToken` was already
in the schema from the original Auth.js scaffold, so no migration.

It is declared in `auth.ts` and never in `auth.config.ts`, which is load-bearing: an email
provider needs an adapter to store its token, Auth.js throws `MissingAdapter` without one,
and `proxy.ts` builds its own instance from the edge-safe config that has no adapter by
design. Putting the provider there would have taken the middleware down on every request
rather than failing at build.

With Resend unconfigured the link prints to the dev console — the same branch the invite
email already took. That is the whole point rather than a fallback: a second local account
needs no mail server, no key and no second GitHub account.

#### The verification, and the two things it found

`localhost` and `127.0.0.1` are different cookie hosts, so one dev server holds two
independent sessions. Five assertions, each confirmed in the server log and in Postgres
rather than only on screen: an uninvited signed-in account gets 404 and not 403; a viewer
renders and simulates the board behind a "View only" badge with no share control; a viewer's
edit is refused with a toast and writes nothing; the same edit succeeds once promoted to
editor and reaches the database; removing the collaborator returns them to 404.

It cost one dev-config change. Next blocks client chunks for a dev request whose origin it
does not recognise, so `127.0.0.1` served the page and then never mounted anything behind a
`dynamic(..., { ssr: false })` — the board, here. Full chrome around an empty canvas, nothing
in the console.

Two findings came out of the run. Re-inviting an existing collaborator with a different role
**upserts** rather than erroring, which is what made "promote to editor" possible at all and
is entirely undocumented in the panel. And a viewer is still shown the replica stepper on a
node's face — harmless, since the store refuses the command, but an affordance whose only
outcome is a refusal. Both recorded in the milestone doc rather than patched: hiding
affordances per role means the board renders differently for different people, which is the
second rendering path already ruled out above.

#### Sharing became a dialog, and the reason is a misclick

`SharePanel` shipped as a Popover, matching `traffic-control.tsx` and
`findings-summary.tsx`. Wrong convention: those two hover beside the board because you
adjust them _while watching it react_, and sharing says nothing about the canvas. It is also
the one surface where a slip grants a stranger write access.

The first version committed visibility on the radio's own change event, which made a misclick
on "Public" instantly a live public link. Visibility is now a draft until Save. Inviting and
removing still commit immediately — each already has its own button; the control that needed
confirming was the one acting on mere selection.

The role chip became a button that toggles viewer and editor, and it deliberately does not
re-invite. Both end at the same upsert, but inviting _notifies_, and being promoted is not a
second "someone shared a design with you" email.

#### Three toast bugs, all found by looking rather than by tests

The toast was 188px left of centre — an offset added when the inspector displaced the board
and the canvas really was narrower than the window, still compensating for a layout that no
longer existed.

It rendered _behind_ an open dialog's backdrop. Everything in `ui/` sat at `z-50`, and at an
equal z-index paint order falls to DOM order: `Dialog` portals to the end of `<body>`, the
toast viewport mounts in the root layout. The toasts this hid were the worst possible ones —
confirmations that the dialog's own action succeeded, since inviting and changing a role both
leave it open. Only the Save path looked right, and only because Save closes the dialog
first.

And they laid out as a list rather than a stack. All three were invisible to typecheck, lint
and the whole suite; all three were obvious on screen.

`.env.example` was in the plan from the start and simply did not get done — no `RESEND_*`
keys, a stale pointer at "Vercel Postgres". It was caught by writing the milestone doc, which
is an argument for writing the doc.

976 tests, up from 948 at the phase's start. Phase 14 is closed, verification included.

## From the roadmap

The phase as the roadmap recorded it, absorbed whole.

### Phase 14 — Permissioned designs, and sharing to an account

**Closed 2026-08-10.** Full task breakdown, decisions and acceptance
criteria in `docs/roadmaps/14-permissioned-designs.md`. Comes off the "Not scheduled" list below, where it read
"Sharing a design _to_ an account, as opposed to via a link" — the only entry naming this
axis. A design stops being strictly single-owner: the same `/designs/[id]` URL opens for an
invited viewer or editor, and for anyone at all once its owner sets it public.

`design/storage/designs.ts` needed no restructuring, which is what kept this phase small.
Every function already took a `userId` and filtered by it, and single-row writes already used
`updateMany`/`deleteMany` so ownership and the write are one statement — so a role check is a
longer `OR`, not a new access layer. The one addition is `writableBy(userId)`, factored out
once a fourth caller needed the identical three branches. `deleteDesign` deliberately does
not use it: an editor can change every field of a design and the history timeline makes that
recoverable, where removing the row is recoverable by nothing.

The authorisation itself is pure. `designRoleFor` (`design/storage/permissions.ts`) takes the
design's own owner/visibility/publicRole and the caller's collaborator row, touches no
database, and returns the caller's ceiling rather than two booleans — because `editor` is a
strict superset of `viewer` everywhere it is consumed, which the schema already says. Every
branch is a unit test rather than an integration test.

| Step                                                                     | State                  |
| ------------------------------------------------------------------------ | ---------------------- |
| 0. Production database, and the deploy that caught a stale Prisma client | done                   |
| 1. Schema — `visibility`, `publicRole`, `DesignCollaborator`             | done                   |
| 2. `designRoleFor`, and the widened storage access queries               | done                   |
| 3. Server Actions — invite, remove, set visibility                       | done                   |
| 4. Resend invite email, with a console fallback                          | done                   |
| 5. A read-only store, and the toast that reports a rejected edit         | done                   |
| 6. `SharePanel`, and the workspace chrome it needed                      | done                   |
| 7. Two-account manual verification                                       | done                   |
| 8. `.env.example`                                                        | done, alongside step 9 |
| 9. Magic-link sign-in, so step 7 needs no second GitHub account          | done                   |

976 tests, up from 948 at the phase's start. Step 7 ran against two real sessions on
2026-08-10 — `localhost` and `127.0.0.1` are different cookie hosts, so one dev server holds
two at once. Five assertions, each confirmed in the server log and in Postgres rather than
only on screen: an uninvited signed-in account gets 404 (not 403); a viewer renders and
simulates the board behind a "View only" badge with no share control; a viewer's edit is
rejected with a toast and writes nothing; the same edit succeeds once promoted to editor and
reaches Postgres; and removing the collaborator returns them to 404. Two findings are
recorded in the milestone doc rather than fixed — a viewer is still shown the replica
stepper, and changing a role is an undocumented re-invite.

Step 9 was not in the plan and exists because step 7 was stuck behind needing a second
_GitHub_ account. Auth.js gains a magic-link provider over Resend, reusing the transport step
4 already built; `VerificationToken` was already in the schema from the Auth.js scaffold, so
no migration. It is declared in `auth.ts` and never in `auth.config.ts` — an email provider
needs an adapter and Auth.js throws `MissingAdapter` without one, so putting it in the config
`proxy.ts` builds from would take the middleware down on every request rather than failing at
build. With Resend unconfigured the link prints to the dev console, which is the whole point:
a second local account needs no mail server and no second GitHub account.

**A realtime path was scoped in depth and walked back before anything was built.** A
self-hosted Python service cannot reach a managed Postgres without a stable egress IP, so
Postgres was to move onto a VPS; it cannot verify an Auth.js session without reimplementing
its JWE format, so Auth.js was to be replaced; Next.js then followed to keep the deployment
coherent. Four infrastructure decisions, each existing only to support the one before it, and
undoing the root collapsed all of them. Nothing about hosting changed in the end. Recorded
because reaching for a managed service instead of building one looks like laziness in a diff
and like sense in a paragraph — and because the permission model above never depended on the
answer either way. The realtime half is Phase 15.

Step 5 is the decision with the longest reach. A read-only design is the same board with
`dispatch` disabled, not a second rendering path — invariant 6's "incompleteness lowers
confidence, never availability" applied to people rather than to documents, so a viewer runs
the simulation exactly as an editor does. The store only ever _describes_ a rejection
(`readOnlyRejection`, a label and a monotonic `occurrence`) rather than acting on one, which keeps it
driveable with no React and no toast library mounted; `DesignProvider` is the single place
that decides what a rejection looks like.

Step 6's `SharePanel` is a centered Dialog rather than the Popover convention its neighbours
follow, and its visibility setting is a draft until Save. Both come from the same observation:
a Popover is for a control you adjust while watching the board respond, and this is the one
surface in the app where a misclick hands a stranger write access. The first version committed
on the radio's own change event, which made a slip onto "Public" a live public link. Its shape
is borrowed from the Google Docs share dialog — the title names the design, "People with
access" lists the owner beside every collaborator, and general access is one dropdown
describing its own current setting rather than three stacked radios, two of which are always
false about the design in front of you.

Step 6 also dragged in work that was not part of the goal: a "View only" badge and a
`SharePanel` need somewhere to live that does not disappear when the inspector is collapsed. The account
controls moved out of the inspector's own top strip into a page header, and the inspector
became a collapsible `Sidebar` that **overlays** the board rather than displacing it — a width
change resizes the Pixi surface and redraws every node, so a panel that displaces makes
opening the inspector cost a full re-render. It shares the board's grid cell, which is what
gives it the board's exact vertical band with neither the traffic bar's height nor the
timeline's written down anywhere. A backdrop-less `Sheet` was considered for the same job and
declined: it portals unconditionally, so it cannot be a grid child at all.
