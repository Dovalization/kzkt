# KZKT roadmap

Assemble a system from typed blocks, connect them, and run traffic through it to
find structural failures. A tool for real systems, not interview prep — and it
sizes to the accuracy of the numbers it is given: reasoning on registry
defaults, sizing on measured ones. _(Reversed from "not a sizing tool" on
2026-08-31 — see ADR-006.)_

This file owns **sequencing and status**. `docs/evidence/design-doc.md` owns the reasoning
behind the order; where the two touch, the rationale lives there and the state
lives here. Open questions are tracked in `CLAUDE.md` under "Open, deliberately"
and expanded in `docs/evidence/design-doc.md` §9 — not duplicated here.

Phases 1 and 2 are the differentiated part. Everything after is table stakes.

## Design decisions

**They live in `docs/adr/`, one per file.** Locked means settled with reasoning recorded,
not merely current. Reopening one is a decision rather than a preference, and the way to
reopen it is a new record that supersedes the old one. Never edit a record into agreement.

The direction, in the order it was decided:

| ADR | Decision                                                              |
| --- | --------------------------------------------------------------------- |
| 007 | Real systems, not interview practice                                  |
| 028 | Git is the substrate, and a design is a file in the user's repository |
| 017 | The funnel is visual, and the gate is the moat                        |
| 041 | One licence, Apache-2.0, for the whole repository                     |
| 047 | A design in this browser has two homes, and neither needs an account  |

The engine and the document:

| ADR | Decision                                                        |
| --- | --------------------------------------------------------------- |
| 008 | Seven archetypes, and numbers a reviewer can judge              |
| 009 | What a design is, and how it changes                            |
| 010 | `solve()` is pure                                               |
| 011 | `accepts` ranks, and never forbids                              |
| 013 | Context boundaries are enforced by the linter                   |
| 014 | An escape hatch waits until the corpus needs one                |
| 018 | A breaker is a rule, because a clockless model cannot say "now" |
| 019 | The headline p99 is a maximum over segments                     |
| 020 | Cost is dimensionless units, never a currency                   |

The board, identity and the rest are 002, 012, 021, 022, 025, 027, 031, 032 and 048.

**Nine decisions were reversed, and both halves of each are kept.** That is the point of
the record: a superseded ADR is the evidence the question was asked before, and the reason
the answer changed.

| Reversed                               | Superseded by | What changed                                                                  |
| -------------------------------------- | ------------- | ----------------------------------------------------------------------------- |
| 001 a server and an account            | 005           | Phase 1.5 added Postgres. Phase 36 removed it                                 |
| 023 the edit history is session-only   | 024           | It shipped with "revisit if it bites". It bit                                 |
| 029 git in the browser is not worth it | 030           | The sha turned out to be makeable                                             |
| 016 open everything, split-licensed    | 041           | KZKT stopped being a hosted product, so AGPL had nothing to protect           |
| 003 an account is required             | 047           | Phase 36 removed Postgres, the reason for the account                         |
| 026 a share link needs no account      | 042           | Nobody built the share link. A public board replaced it                       |
| 037 the edge default is now fixed      | 039           | "Fixed" marked every end and so marked none. An end is yours or the board's   |
| 042 a public board that keeps nothing  | 046           | A reload lost the work. A design starts with no account, and the tab keeps it |
| 046 a design starts with no account    | 047           | A closed tab lost the work. A design in this browser has two homes            |

Two more reversals have no superseded half, because the thing they reversed was never
written as a record: 002 the square-on camera, and 006 the conditional sizing claim.

## Phases

One record per phase in [`docs/roadmaps/`](./docs/roadmaps/). This table is the sequence
and the state; the record is what happened.

Numbers with gaps are not missing work. A phase that was scoped and then absorbed into
another keeps its number free rather than having it reused, so a citation written at the
time still resolves.

| #    | Phase                                                                     | Status            | Record                                                                                                                       |
| ---- | ------------------------------------------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 0    | Scaffold                                                                  | closed            | [`00-a-design-with-no-code.md`](./docs/roadmaps/00-a-design-with-no-code.md)                                                 |
| 1    | The thing runs                                                            | closed            | [`01-the-thing-runs.md`](./docs/roadmaps/01-the-thing-runs.md)                                                               |
| 1.5  | Framework, auth, cloud save                                               | closed            | [`01.5-moving-the-whole-thing.md`](./docs/roadmaps/01.5-moving-the-whole-thing.md)                                           |
| 2    | Retries, timeouts, and the fixed point                                    | closed            | [`02-retries.md`](./docs/roadmaps/02-retries.md)                                                                             |
| 3    | Rules and the matcher                                                     | closed            | [`03-rules.md`](./docs/roadmaps/03-rules.md)                                                                                 |
| 3.5  | Design diff and run history                                               | closed            | [`03.5-design-diff-and-run-history.md`](./docs/roadmaps/03.5-design-diff-and-run-history.md)                                 |
| 4    | A scenario becomes a loadable problem                                     | closed 2026-08-05 | [`04-a-scenario-becomes-a-loadable-problem.md`](./docs/roadmaps/04-a-scenario-becomes-a-loadable-problem.md)                 |
| 4.5  | The submission gate, and an exercise set                                  | closed 2026-08-06 | [`04.5-the-submission-gate.md`](./docs/roadmaps/04.5-the-submission-gate.md)                                                 |
| 5    | Fallbacks, breakers, and what it costs                                    | closed 2026-08-06 | [`05-fallbacks.md`](./docs/roadmaps/05-fallbacks.md)                                                                         |
| 6    | Group authoring                                                           | closed 2026-08-06 | [`06-group-authoring.md`](./docs/roadmaps/06-group-authoring.md)                                                             |
| 7    | Async latency semantics                                                   | closed 2026-08-06 | [`07-async-latency-semantics.md`](./docs/roadmaps/07-async-latency-semantics.md)                                             |
| 8    | Import from Kubernetes manifests                                          | closed 2026-08-07 | [`08-import-from-kubernetes-manifests.md`](./docs/roadmaps/08-import-from-kubernetes-manifests.md)                           |
| 9    | Account required, and the end of local-only mode                          | closed 2026-08-07 | [`09-account-required.md`](./docs/roadmaps/09-account-required.md)                                                           |
| 10   | Import from OpenTelemetry traces                                          | closed 2026-08-07 | [`10-import-from-opentelemetry-traces.md`](./docs/roadmaps/10-import-from-opentelemetry-traces.md)                           |
| 11   | A richer registry, and the first free rule                                | closed 2026-08-07 | [`11-a-richer-registry.md`](./docs/roadmaps/11-a-richer-registry.md)                                                         |
| 12   | Apply a rule's fix, for the rules that can prove it                       | closed 2026-08-08 | [`12-apply-a-rules-fix.md`](./docs/roadmaps/12-apply-a-rules-fix.md)                                                         |
| 13   | Closed-form capacity fixes, and the one rule that needs to search         | closed 2026-08-08 | [`13-closedform-capacity-fixes.md`](./docs/roadmaps/13-closedform-capacity-fixes.md)                                         |
| 14   | Permissioned designs, and sharing to an account                           | closed 2026-08-10 | [`14-permissioned-designs.md`](./docs/roadmaps/14-permissioned-designs.md)                                                   |
| 15   | Undo becomes an inverse command                                           | closed            | [`15-undo-becomes-an-inverse-command.md`](./docs/roadmaps/15-undo-becomes-an-inverse-command.md)                             |
| 16   | Document history: persisted, authored, revertible                         | closed            | [`16-document-history.md`](./docs/roadmaps/16-document-history.md)                                                           |
| 17   | Presence, live cursors, and one editor per node                           | closed            | [`17-presence.md`](./docs/roadmaps/17-presence.md)                                                                           |
| 18   | Issues and Timeline, in a panel at the bottom                             | closed 2026-08-19 | [`18-issues-and-timeline.md`](./docs/roadmaps/18-issues-and-timeline.md)                                                     |
| 19   | the file format, which is public API                                      | built 2026-08-19  | [`19-the-file-format.md`](./docs/roadmaps/19-the-file-format.md)                                                             |
| 20   | multiplayer comes out                                                     | closed 2026-08-20 | [`20-multiplayer-comes-out.md`](./docs/roadmaps/20-multiplayer-comes-out.md)                                                 |
| 21   | the document forgets the room                                             | closed 2026-08-20 | [`21-the-document-forgets-the-room.md`](./docs/roadmaps/21-the-document-forgets-the-room.md)                                 |
| 22   | the engine moves into a package of its own                                | closed 2026-08-20 | [`22-the-engine-moves-into-a-package.md`](./docs/roadmaps/22-the-engine-moves-into-a-package.md)                             |
| 23   | `kzkt check`, and the engine goes out into the world                      | built 2026-08-20  | [`23-kzkt-check.md`](./docs/roadmaps/23-kzkt-check.md)                                                                       |
| 25   | the magic link retires                                                    | closed 2026-08-20 | [`25-the-magic-link-retires.md`](./docs/roadmaps/25-the-magic-link-retires.md)                                               |
| 26   | a scenario attempt dies with the tab, and needs an account first          | closed 2026-08-20 | [`26-a-scenario-attempt-dies-with-the-tab.md`](./docs/roadmaps/26-a-scenario-attempt-dies-with-the-tab.md)                   |
| 27   | sharing retires, and a design is one person's                             | closed 2026-08-26 | [`27-sharing-retires.md`](./docs/roadmaps/27-sharing-retires.md)                                                             |
| 29   | the forge identity                                                        | closed 2026-08-20 | [`29-the-forge-identity.md`](./docs/roadmaps/29-the-forge-identity.md)                                                       |
| 29.5 | a second Git provider, and the flow that connects it                      | closed 2026-08-20 | [`29.5-a-second-git-provider.md`](./docs/roadmaps/29.5-a-second-git-provider.md)                                             |
| 30   | the provider port, and a repo you can read                                | closed 2026-08-20 | [`30-the-provider-port.md`](./docs/roadmaps/30-the-provider-port.md)                                                         |
| 31   | the draft repo, and a design that commits itself                          | closed 2026-08-20 | [`31-the-draft-repo.md`](./docs/roadmaps/31-the-draft-repo.md)                                                               |
| 31.5 | one file, and a design that is one                                        | closed 2026-08-23 | [`31.5-one-file.md`](./docs/roadmaps/31.5-one-file.md)                                                                       |
| 32   | the working tree: git in the browser                                      | closed 2026-08-25 | [`32-the-working-tree.md`](./docs/roadmaps/32-the-working-tree.md)                                                           |
| 33   | the workspace: several repos, and push                                    | closed 2026-08-26 | [`33-the-workspace.md`](./docs/roadmaps/33-the-workspace.md)                                                                 |
| 34   | out of Postgres                                                           | closed 2026-08-30 | [`34-out-of-postgres.md`](./docs/roadmaps/34-out-of-postgres.md)                                                             |
| 35   | designs leave the table                                                   | closed 2026-08-26 | [`35-designs-leave-the-table.md`](./docs/roadmaps/35-designs-leave-the-table.md)                                             |
| 36   | Postgres goes, and the container with it                                  | closed 2026-08-26 | [`36-postgres-goes.md`](./docs/roadmaps/36-postgres-goes.md)                                                                 |
| 37   | the git surfaces, and the one that is missing                             | closed            | [`37-the-git-surfaces.md`](./docs/roadmaps/37-the-git-surfaces.md)                                                           |
| 38   | one address for a design                                                  | closed 2026-08-26 | [`38-one-address-for-a-design.md`](./docs/roadmaps/38-one-address-for-a-design.md)                                           |
| 38.5 | one panel for git, and a status bar that only reports                     | closed 2026-08-27 | [`38.5-one-panel-for-git.md`](./docs/roadmaps/38.5-one-panel-for-git.md)                                                     |
| 39   | a conflict is two designs you can run                                     | built 2026-08-27  | [`39-a-conflict-is-two-designs-you-can-run.md`](./docs/roadmaps/39-a-conflict-is-two-designs-you-can-run.md)                 |
| 39.5 | git is real                                                               | closed 2026-08-27 | [`39.5-git-is-real.md`](./docs/roadmaps/39.5-git-is-real.md)                                                                 |
| 40   | propose from the canvas, and the gate says what changed                   | closed            | [`40-propose-from-the-canvas.md`](./docs/roadmaps/40-propose-from-the-canvas.md)                                             |
| 43   | the provider port grows its second adapter                                | closed            | [`43-the-provider-port-grows-a-second-adapter.md`](./docs/roadmaps/43-the-provider-port-grows-a-second-adapter.md)           |
| 44   | the board reads at every distance, and a chip that did not earn its place | closed 2026-08-30 | [`44-the-board-reads-at-every-distance.md`](./docs/roadmaps/44-the-board-reads-at-every-distance.md)                         |
| 45   | an edge you can aim, and three rules that had to go                       | closed 2026-08-30 | [`45-an-edge-you-can-aim.md`](./docs/roadmaps/45-an-edge-you-can-aim.md)                                                     |
| 46   | the three numbers the sizing claim was sequenced behind                   | closed 2026-08-31 | [`46-the-three-numbers-the-sizing-claim.md`](./docs/roadmaps/46-the-three-numbers-the-sizing-claim.md)                       |
| 47   | a palette you summon, and a component's summary                           | closed 2026-09-04 | [`47-a-palette-you-summon.md`](./docs/roadmaps/47-a-palette-you-summon.md)                                                   |
| 48   | one extent, and the repairs that follow                                   | closed 2026-09-07 | [`48-one-extent.md`](./docs/roadmaps/48-one-extent.md)                                                                       |
| 51   | an edge that stays where you put it                                       | closed 2026-09-08 | [`51-an-edge-that-stays-where-you-put-it.md`](./docs/roadmaps/51-an-edge-that-stays-where-you-put-it.md)                     |
| 49   | a card you cannot drop on another                                         | closed 2026-09-08 | [`49-a-card-you-cannot-drop-on-another.md`](./docs/roadmaps/49-a-card-you-cannot-drop-on-another.md)                         |
| 50   | the face                                                                  | closed 2026-09-09 | [`50-the-face.md`](./docs/roadmaps/50-the-face.md)                                                                           |
| 52   | yours or the board's                                                      | closed 2026-09-10 | [`52-yours-or-the-boards.md`](./docs/roadmaps/52-yours-or-the-boards.md)                                                     |
| 53   | nothing is lost                                                           | closed 2026-09-15 | [`53-nothing-is-lost.md`](./docs/roadmaps/53-nothing-is-lost.md)                                                             |
| 54   | the numbers say what they mean                                            | closed 2026-09-15 | [`54-the-numbers-say-what-they-mean.md`](./docs/roadmaps/54-the-numbers-say-what-they-mean.md)                               |
| 57   | the operator's first picture                                              | closed 2026-12-06 | [`57-the-operators-first-picture.md`](./docs/roadmaps/57-the-operators-first-picture.md)                                     |
| 57.5 | a figure you can check                                                    | closed 2026-12-06 | [`57.5-a-figure-you-can-check.md`](./docs/roadmaps/57.5-a-figure-you-can-check.md)                                           |
| 56.5 | checks that need no real system                                           | closed 2026-12-08 | [`56.5-checks-that-need-no-real-system.md`](./docs/roadmaps/56.5-checks-that-need-no-real-system.md)                         |
| 59   | the first hour                                                            | built 2026-12-08  | [`59-the-first-hour.md`](./docs/roadmaps/59-the-first-hour.md)                                                               |
| 56   | components behave like the product they name                              | closed 2026-12-09 | [`56-components-behave-like-the-product-they-name.md`](./docs/roadmaps/56-components-behave-like-the-product-they-name.md)   |
| 70   | a design starts with no account                                           | closed 2026-12-10 | [`70-a-design-starts-with-no-account.md`](./docs/roadmaps/70-a-design-starts-with-no-account.md)                             |
| 71   | scenarios, starters and import with no account                            | built 2026-12-10  | [`71-scenarios-starters-and-import-with-no-account.md`](./docs/roadmaps/71-scenarios-starters-and-import-with-no-account.md) |
| 72   | one dialog for a design's name and home                                   | built 2026-12-12  | [`72-one-dialog-for-a-designs-name-and-home.md`](./docs/roadmaps/72-one-dialog-for-a-designs-name-and-home.md)               |

**48, 51, 49, 50 are one arc and ran in that order**, which is why the numbers are out of
sequence in the table above: the rows are in the order the phases were BUILT, and the phase
numbers are the order they were scoped in. `docs/evidence/scope-board-ux.md` is the scoping
note the four came out of, and §7 records why the build order was chosen — complaint-first,
with the cheapest of the three second so that every measurement after it describes a board
somebody could have built.

**Work between the phases** — three interludes, two audits, a substrate re-ask, a quality
pass, a coherence pass, and the four number moves behind Phase 46's claim — is
[`interludes.md`](./docs/roadmaps/interludes.md). It also carries the git-native arc's own
decomposition of phases 19 to 43.

## Next up, not started

- **The path to the day the repository opens** (rescoped 2026-12-09). Phase 56 ran longer than
  its plan, and its second pass had no list that says when it closes. On 2026-12-09 the product
  owner cut the work before the repository opens to what a visitor sees. A visitor reads the
  README, opens a starter on the board with no account, and reads some files. The order is:
  1. ~~Phase 56 closes when item 26 of `MODEL.md` §8 is repaired and signed off.~~ **Closed
     2026-12-09.** The help of three settings that the model does not read says so. Each other
     row of its second pass moved to Phase 68.
  2. Phase 62 gives a visitor the starters on the real board. Its share link and its two
     starters from incident reports move to Phase 69.
  3. Phase 63 opens the repository. It no longer waits for Phase 55. It gets a history with no
     private name in a new repository, a case study, and a look at each starter in a browser.
     An agent with one task and no knowledge of the code does the first fresh pass.

  Each new question about the solver gets one short note, and then the product owner decides.
  No prototype comes before that decision.

- **The candidate phases from the product audit** (queued 2026-09-14, in the order agreed).
  Step 8 of `docs/evidence/scope-product-audit.md` gave each of the 86 observations a candidate
  phase, and the product owner agreed each phase on 2026-09-14. The audit note holds the scope
  and the checks of each one. Trust comes first: work that can lose data, then the three phases
  for numbers that are wrong or say too much. Performance, comparison, the first hour and groups
  follow them.

  1. ~~**Phase 53 — nothing is lost** (M).~~ _(**Closed 2026-09-15**,
     `docs/roadmaps/53-nothing-is-lost.md`.)_ Conflicts keep the user's work and never force.
     A84 gets an investigation, then a fix. Commit messages describe the change.
  2. ~~**Phase 54 — the numbers say what they mean** (M).~~ _(**Closed 2026-09-15**,
     `docs/roadmaps/54-the-numbers-say-what-they-mean.md`.)_ Rules read the traffic that
     reaches an edge, three new rules report first and fail later, and the summaries state
     exact figures.
  3. ~~**Phase 57 — the operator's first picture** (L).~~ _(**Closed 2026-12-06**,
     `docs/roadmaps/57-the-operators-first-picture.md`.)_ An import derives what its input
     shows and marks each guess, and observed figures sit beside the board's.
  4. ~~**Phase 57.5 — a figure you can check** (M).~~ _(**Closed 2026-12-06**,
     `docs/roadmaps/57.5-a-figure-you-can-check.md`.)_ The event simulation joins the test suite,
     and `MODEL.md` gets a table of the error that it measures. The trace import takes the own
     work of a request (T2). Each observed figure holds its count of requests, and the inspector
     says when the count is small (T3). No solver number moves.
  5. ~~**Phase 56 — components behave like the product they name** (XL).~~ _(**Closed
     2026-12-09**, `docs/roadmaps/56-components-behave-like-the-product-they-name.md`. It started
     on 2026-12-06. Step 0 is the record: an
     investigation of the ceiling, and three decisions. The product owner took each
     recommendation on the same day. **The first pass closed on 2026-12-07.** It found two defects
     of the ceiling, `MODEL.md` §8 items 24 and 25, and they wait for the second pass.)_ Six solver changes
     in two passes, each with the product owner's sign-off on its numbers. The thread-pool ceiling
     goes first. On 2026-12-06 the product owner added the observations of
     `docs/evidence/scope-model-trust.md` to it:
     - The first pass also reports up to which rate a design recovers by itself (T7). It is a new
       figure, and no figure moves. The figure states that it assumes clients that do not wait for
       an answer.
     - The number pass also fixes how a caller waits. A call that a share of the requests makes
       is a share (T1, T4), and calls in sequence add (T5). Calls in parallel wait for the
       longest call of each request (`MODEL.md` §8, item 20). The import writes the share in the
       same pass, so the board never shows a median that is too low.
     - A chain keeps adding the quantiles of its nodes, and `MODEL.md` states it (T6).
     - The stop rule of the solve holds a slow loop until it settles (T8).
     - The event simulation of Phase 57.5 gives each sign-off its error, beside the figures before
       and after.
     - Phase 56.5 comes between the two passes. The number pass starts when it closes. It closed
       on 2026-12-08, and it moved one line of its "Done when" to the number pass: the CLI and
       the board give the same output, with correctly rounded `exp`, `log` and `pow`
       (`MODEL.md` §8, item 29). That line landed on 2026-12-08, and `pnpm check:engines` finds no
       difference.
     - On 2026-12-07 the product owner took the decisions of the number pass, and the record has
       each one. The pass also repairs items 24 to 28 of `MODEL.md` §8. The depth of a queue and
       the cost of a write become settings.
     - **Cut on 2026-12-09.** The repair of the hold and the wait for a thread landed on that
       day, in `da49b116`, for items 24, 25 and 28. The phase closes when item 26 is repaired
       and signed off. Item 26 landed on 2026-12-09 for a call with one attempt, with the
       sign-off of the product owner. The phase closed on that day. Each other row of the second
       pass moved to Phase 68, with the time of a solve and the two settings.
  6. **Phase 56.5 — checks that need no real system** (M). _(**Agreed 2026-12-07**, as stage 2 of
     a method to validate the model. **Started 2026-12-07**,
     `docs/roadmaps/56.5-checks-that-need-no-real-system.md`, with its decisions taken. **Closed
     2026-12-08.** The engines check moved to the second pass of Phase 56.)_ No real system is available to check the model against.
     So the phase checks it in each way that needs none. Stage 1 landed with step 2 of Phase 56.
     This phase holds:
     - The method, written down. `MODEL.md` gives each kind of figure its strongest check, and
       the level of agreement that each check claims. The claim of a single-digit error then
       cites it.
     - Relations that hold with no right answer, across the whole solver, on the designs of
       `tests/bench/designs.ts`. No new dependency.
     - Erlang-C against the event simulation, with nothing else between them.
     - Clients in the event simulation that wait for an answer, to size the error of clients that
       do not.
     - The test of the Alibaba traces that the own time of a request does not change with its
       count of calls. Its download of 213 MB needs a new approval.
     - A list of the patterns that real systems show, from the Alibaba traces, the summary data
       of Meta (ATC '23) and incident reports.
     - The CLI and the board give the same figures. The test solves each design of the corpus
       and of `tests/bench/designs.ts` in Node and in Safari, and compares the solve output byte
       for byte. ECMAScript does not require `Math.exp` and `Math.log` to round the same way in
       each engine. A figure at an objective, or a design with two stable states, can then get
       two verdicts. If the outputs differ, the solver takes a fixed implementation of those
       functions. _(Added 2026-12-07.)_
  7. **Phase 55 — the board keeps up** (L). Cached routes, dashes with no new geometry, and a pan
     that moves the world. The target is 250 nodes on a typical laptop. _(From 2026-12-09 it
     follows Phase 63. A shipped starter has 8 nodes at most.)_
  8. **Phase 58 — two options side by side** (L). "Duplicate design", a comparison table, and
     objectives and accepted risks in the design file.
  9. **Phase 59 — the first hour** (M). _(**Started 2026-12-07**, `docs/roadmaps/59-the-first-hour.md`,
     beside Phase 56.5, with its decisions taken. **Steps 0 to 7 built 2026-12-08**. The fresh
     pass waits.)_ The palette, the zoom and the request types that
     a first user finds with no help. _(From 2026-12-09 the fresh pass is a step of Phase 63,
     on the route of Phase 62.)_
  10. **Phase 60 — groups hold their members** (M). Arrange keeps groups together, and a design
      with no layout opens readable.

- **Phase 61 — one name for each thing** (XL). _(**Scoped and agreed 2026-12-07**,
  `docs/evidence/scope-vocabulary.md`. **Started 2026-12-07**,
  `docs/roadmaps/61-one-name-for-each-thing.md`.)_ The solver has two names or more for one thing
  in 12 places, and 7 words that have several meanings. Three documents define terms, and none
  holds the nouns of the solver.

  The phase writes one glossary, `docs/reference/GLOSSARY.md`, with a section for each bounded
  context, and a check that keeps it. Then it changes the names, one thing in each commit. No
  figure moves: the parity test and the sign-off harness of Phase 56 are the check. Fourteen keys
  of the design file and two families of rule ids change too, in one format version with one
  migration.

  The glossary has its Simulation section. Each other context starts with a scout pass, by
  read-only Sonnet agents, all seven at once. The checks of step 3 can start now. Phase 56 closed
  on 2026-12-09, so the solver, the solve output and the node card can take their new names.

  **Deployed on 2026-12-12**, at `28023ee2`: the format line `kzkt/design@1`, the rule ids with
  the notice for an old id, the names of the solve output and the words on the screen. Still to
  come, inside the package: segment becomes request class, and failure becomes error rate where
  the value is a rate.

- **Phase 62 — a board anyone can run** (M). _(**Scoped and agreed 2026-12-07**,
  `docs/roadmaps/62-a-board-anyone-can-run.md`, ADR-042.)_ A visitor with no account edits a
  starter or a shared design on the real board, and a reload discards it. It starts after
  Phase 59.

  **Cut on 2026-12-09.** The steps of Phase 59 are built, so this phase can start. Before the
  repository opens, a visitor gets the starters. The share link and the two starters from
  incident reports are Phase 69.

  **Built on 2026-12-09**, at `/try`. Steps 0 to 3, 5 and 6 are in. The phase closes when the
  deployed app serves the route.

  **Superseded on 2026-12-10** by ADR-046 and Phase 70, before that deploy. The route repeated
  the scenarios, and a reload and a sign-in lost the work.

- **Phase 63 — the repository opens** (M). _(**Scoped and agreed 2026-12-07**,
  `docs/roadmaps/63-the-repository-opens.md`.)_ The readiness pass, and then the product owner
  makes the repository public. It starts when Phases 56, 59, 55 and 62 close. Phases 58, 60
  and 61 can follow it.

  **Rescoped 2026-12-09.** The switch waits for Phases 56 and 62 only. Phase 55 follows it. A
  step that reads no solver figure can start now. The phase also removes each private name
  from the history, with a rewrite that keeps each commit. The new history goes to a new
  repository. A case study about the solver and the CLI release ship with the repository.

- **Phase 64 — the smallest break** (M). _(Agreed 2026-12-07. No record yet.)_ The solver
  searches for the smallest set of changes that breaks an objective, and removes each change that
  the break does not need. A change is a lost node, one replica fewer, a slower service, a higher
  error rate or a cut edge.

  Each candidate is one solve, so the search is fast and gives the same answer each time. The
  result shows on the board, and `kzkt check` can fail on it. It starts after the number pass of
  Phase 56, because a search over wrong figures reports wrong breaks. It follows Phase 63.

- **Phase 65 — an assistant can run the solver** (M). _(Agreed 2026-12-07. No record yet.)_ An
  MCP server gives an AI assistant three tools: solve a design, check it, and list its findings.
  Each figure that the assistant supplies gets the mark `assumed` (ADR-040).

  The server runs the package on the machine of the user, and no KZKT server is in the path. It
  starts after the CLI release of Phase 63.

- ~~**Phase 66 — a limit that a node states** (M).~~ _(**Closed 2026-12-13**,
  `docs/roadmaps/66-a-limit-that-a-node-states.md`.)_ A node can state a rate limit, for all
  traffic or for each request class. It admits requests up to the limit, refuses the others at
  once, and adds no wait. An API gateway, a load balancer, a sidecar and a new node for a
  third-party API take the setting. A retry into the limit is a finding, and the error table
  has two new rows (`JOURNEYS.md` D1.6 holds).

- **Phase 67 — a measured figure says where and when** (S). _(Agreed 2026-12-07. No record yet.)_
  A figure with the source `measured` can hold a date and a short text for its place. The
  inspector shows the age of the figure (`JOURNEYS.md` O2.1). It is an addition to the file
  format, and no solver number moves. It starts after Phase 56.

- **Phase 68 — the number pass, after the repository opens** (XL). _(Agreed 2026-12-09. No
  record yet.)_ It holds each row of the second pass of Phase 56 that did not land. They are stream partitions, the full queue, the unit of a replica, and a share and a sequence. Calls in parallel, the stop rule and the timeout behind a cache are there too. The settings for the depth of a queue
  and the cost of a write come with them. So do the rule of the circuit breaker and the text of
  the meter.

  It also holds the items of `MODEL.md` §8 that the repair of the hold left open. They are 26, the wide form of 32, and 33 to 36. Item 38, found on 2026-12-14, is there too, and so is the time of a solve. The record of Phase 56 has each row and each decision. Phases 64 and
  66 wait for this phase, where their entries name the number pass of Phase 56. It follows
  Phase 63.

  The order, agreed 2026-12-09:
  1. A retried call into a node at its rate, the second form of item 33. It errs in the
     direction that is not safe. The prototype of the hold over the calls that each callee
     admits waits here too. It repairs the rest of item 26, and it fails on this form.
  2. Calls in parallel, calls in sequence and a share. They need a decision on the file format
     first. Item 36, a fan-out into a full target, and item 38, a fan-out into a rate limit,
     come with them.
  3. Stream partitions, the full queue and the unit of a replica. They replace the help text
     of 2026-12-09.
  4. The stop rule, the timeout behind a cache, and items 34 and 35. The two settings, the rule
     of the circuit breaker and the text of the meter come with them.
  5. The time of a solve, with Phase 55. Each is about a large design. The pool model of
     item 26 takes one step for each thread (`closed-network.ts`). Since 2026-12-09 the solve
     holds a thread count at 500,000, the widest concurrency slider, so a solve stays fast.
     The bound hides the cost and does not remove it. A cut where every server is busy was
     tried, and it still hung with a server count near 10¹². The candidate is the fluid limit,
     which moves figures in that corner.

- **Phase 69 — a design in a link, and two outages** (M). _(Agreed 2026-12-09. No record
  yet.)_ Steps 4 and 7 of Phase 62. A share link holds a design in the URL. Two starters each
  rebuild a published outage. Those starters wait for Phase 68, because their figures must not
  move after they ship. It follows Phase 63.

- **Phase 70 — a design starts with no account** (M to L). _(**Done and deployed 2026-12-10**
  at `c92dddc3`, `docs/roadmaps/70-a-design-starts-with-no-account.md`, ADR-046.)_ A visitor opens
  `/designs/new` and gets a named design, empty or from a starter. The tab keeps it across a
  reload, and closing the tab discards it. The playground goes. It comes before Phase 63.

- **Phase 71 — scenarios, starters and import with no account** (M). _(**Built 2026-12-10, deployed
  at `9acfe99f`**, `docs/roadmaps/71-scenarios-starters-and-import-with-no-account.md`.)_ A visitor
  opens a scenario, opens its starter as a design, and imports a file. It starts after the
  deploy of Phase 70.

- **Phase 72 — one dialog for a design's name and home** (L). _(**Built. 72a deployed
  2026-12-12 at `0d17ea93`**, `docs/roadmaps/72-one-dialog-for-a-designs-name-and-home.md`.)_ One dialog over
  the board holds the name of a design and the place where it is kept. A rename changes the
  address with no reload, and a visitor who signs in keeps the work.

- ~~**Phase 52 — yours or the board's.**~~ _(Queued 2026-09-10, ADR-039. **Closed the same
  day**, `docs/roadmaps/52-yours-or-the-boards.md`.)_ An end is a port you chose, or the board's
  choice. The browser check and the work after it found nine defects. All nine are fixed.

- ~~**What is left of the Phase 52 browser check.**~~ _(Queued 2026-09-10. **Closed the same
  day**: the rest of F1 in `f90bf4e`, F5 in `5870959`, the rest of F8 in `ff96e3c`.)_ A file can still hold the route of an
  edge deleted before `0de5afe` (the rest of F1). Arrange can put a card on a card outside the
  selection (F5). A starter or an older file can have edges with no route entry, and they float
  (the rest of F8).

  Each needs a decision first. A reader or `kzkt fmt` that removes old entries is a format
  decision. F5 needs a rule for the cards outside the selection. A starter needs a rule for
  when the board writes its sides.

- ~~**Retune the scenarios, once, against a model that has stopped moving.**~~ _(Queued
  2026-09-03; **landed the same day.**)_

  Every solver change that moves a number forces a scenario re-measure, and `checkout.fan-out`'s
  cliff had already moved twice for that reason — 4x→8x as authored, 4x→6x once a write was charged
  to every replica, and 2x→3x under a write duration on the SQL store. Each move rewrote the
  scenario's measured note and between two and eight pinned assertions.

  **The rule that came out of it, and it held: land model mechanisms whenever they are ready, land
  the numbers that move the corpus in one pass.** A mechanism declaring nothing is additive by
  construction and provably so — `Capacity.writeServiceTimeMs` shipped with a test asserting a
  solve is byte-identical with it absent. A number is never additive.

  What the one pass was: the drain's other half (audit item 19, as the write's DURATION and not the
  replication multiplier — the 767ms the audit row carried was the copies on a per-machine wall
  clock, reproduced and declined), `storage.sql` declaring a write at twice a read, and **checkout's
  65% write share, which was the wrong number**: at 35% the scenario has the shape it was authored
  with, quiet at 4x and apart from 4.5x, and no grade in the corpus moved net. The first declared
  number also found two defects that 2,014 passing tests could not see while every segment cost the
  same — a segment `carries` keeps off a node owning that node's card, and the fix resolver replaying
  a drain the walk had given up. `docs/evidence/scope-corpus-retune.md` has each step's diff. What
  stays queued behind the same gate is unchanged: a capacity-only write cost for `storage.search`
  and `storage.vector`, `storage.nosql`'s quorum, `storage.object`'s rate, and per-segment cost
  within a kind.

  Queued behind the same gate: a capacity-only write cost for `storage.search` and `storage.vector`,
  whose indexing is asynchronous so the latency does not move; whether `storage.nosql` can declare
  one without double-counting its quorum; and per-segment cost WITHIN a kind, which is the larger
  half and unreachable today.

## Not scheduled

Deliberately unsequenced until earlier phases settle — listing them here so they
are not mistaken for oversights.

- **A range on each figure, and a backtest** _(decided 2026-12-06,
  `docs/evidence/scope-model-trust.md`, steps 8 and 9)_. A figure shows the range that its inputs
  give it: the count of requests behind an observed figure, or a range that a user declares. The
  board also names the input whose range moves the figure most, so the user knows what to measure
  next. A backtest fits a design to a capture at one load, predicts a second load, and publishes
  the error. Each has a trigger and no date. The range is ready when the number pass of Phase 56
  has landed. The backtest is ready when a second capture of a real system exists.

  Stage 3 of the method of Phase 56.5 joins it. It takes the inputs and their ranges from the
  Alibaba traces. It also searches for published measurements that state each input, for a fixed
  time.

- **A model of writes that slow each other** _(decided 2026-12-07,
  `docs/roadmaps/56-components-behave-like-the-product-they-name.md`)_. A store has no lock. A
  write is charged to each copy of its partition, and it can have its own service time. A model
  of contention needs a figure that few teams measure. The trigger is a team with measured
  figures that shows an incorrect write latency near the ceiling.

- **The copy of the inspector, read as a whole** _(raised 2026-12-07)_. The headings "Why" and
  "Why it serves less" came one at a time. The product owner wants to read the words of the
  whole inspector again, and possibly to group its panels.

- ~~**`diffDesigns` is blind to `setTitle`.**~~ — **fixed 2026-08-19.** Renaming a design
  produced an empty diff, so the panel printed "this is the same design" — the one answer
  its own comment says it must never get wrong. `DesignDiff` now carries `titleChanged`.

  The interesting half was the guard. `tests/design-diff.test.ts` checked coverage against
  a **hand-written** list of eleven command arms against a union of fourteen, so `setTitle`,
  `unsetParam` and `unsetLayout` had each been added without it noticing — precisely the
  failure its own comment described. It is a `Record` keyed by the op union now, so a new
  arm is a missing key and a missing key does not compile. Verified by removing `setTitle`
  from it: the file stops type-checking.

  The exclusions are proved rather than asserted, too. `move` and `unsetLayout` are left out
  because layout cannot move the canonical form, and a second test now demonstrates that
  instead of a comment claiming it — checked by letting `layout` into the canonical form and
  watching it fail.

- ~~**`DesignDiff.impact` is declared and never used.**~~ — **deleted 2026-08-19.** It typed
  a solved before/after that nothing ever wrote, and the module doc explained at length how a
  caller would attach it. No caller ever did — `design-diff.tsx` computes the same thing as a
  SIBLING of the diff rather than a field on it, which is the better shape and the one that
  actually shipped.

  Deleting it took `SolveResult` and `WorkloadSpec` with it: they were imported into the
  structural differ for that field alone, so `design/diff.ts` no longer reaches into
  `@/simulation` at all. What changed between two designs and what that change DID are
  separate questions, and only the second one needs a workload.

  Phase 38's PR view still wants both together — it should compose them where it lives, the
  way the popover already does, rather than embedding a solver-shaped field in a pure
  structural diff.

- ~~**`Provenance` puts a wall-clock timestamp inside the canonical form.**~~ — **fixed
  2026-08-19 by deleting `createdAt`.** Both importers stamped the import's own clock,
  `toCanonicalDesignForm` excludes only `layout`, and `solveKey` is built from it — so one
  manifest set imported twice produced two designs that compared as different and missed
  the solve cache, for a reason that was not semantic.

  ISO formatting was not the issue and never had been: both call sites already passed
  `new Date().toISOString()`. A wall clock breaks identity in any format.

  Dropped rather than excluded from the canonical form, because the field could not have
  earned its cost — its own comment admitted it recorded when the IMPORT ran rather than
  when the value was observed, so it could never answer how stale a measurement was, the
  only question a date there would be for. `source: "measured" | "derived"` stays, being
  the half that says something. `import-manifests.ts` called `createdAt` "the only other
  clock here", so both importers are pure functions of their inputs again and the `now`
  parameter is gone from them and from every caller. The determinism test compares
  canonical forms now, which is what a reintroduced clock would break.

- ~~**A held-connection archetype, and a coordination store.**~~ **Half shipped, half deleted — see the record below.** Found by trying to model KZKT
  itself during Phase 17 and failing, which is worth recording precisely because the tool's
  claim is that it is for real systems rather than interview practice.

  The request path models fine — browser, CDN, Next server, Postgres. Two things do not.
  **A WebSocket is a held slot, not a rate**, and the whole engine propagates rates. It is
  nearly expressible as a service request with a very long service time, except
  `serviceTimeMs` is capped at 2000 in the schema and a room's `maxDuration` is 1,800,000 —
  off by three orders of magnitude, and the cap is right for a request handler. So the
  dominant capacity fact about this app, how many concurrent editors one instance holds,
  is exactly what the model cannot say. **And Redis is not a cache here.** `cache.redis` is
  the `cache` archetype, which is about hit rate and absorbed reads; this Redis absorbs
  nothing and is a coordination store plus a message bus. Splitting it across `cache.redis`
  and `stream.log` describes neither half.

  Two separable pieces of work: an archetype whose capacity is measured in concurrent
  connections rather than requests per second, and a component for coordination state that
  is not pretending to be a cache. Adding an archetype is an engine change (invariant 9) and
  deliberately rare, so this needs a real case behind it — this is the first one, and the
  second should be found before either is built. Third-party calls with no scaling story of
  their own (Resend, the OAuth provider) are a smaller third gap noticed at the same time.

  **Re-tested 2026-08-16, before hunting for that second case: no archetype is needed, and
  the engine change is off.** Two mistakes in the diagnosis above.

  `serviceTimeMs` is not "capped at 2000 in the schema". The cap is a param bound in
  `registry/components/app-server.yaml`, which is the right bound for a request handler and
  says nothing about any other component; `SOLVER_FIELD_DOMAIN` allows the field up to
  Infinity. And modelling the socket as a `sync` edge is what put a 30-minute hold on the
  caller's latency budget — a browser holds a socket, it does not wait on one.

  Modelled as an `async` edge into a `service` whose `concurrency` is the socket ceiling and
  whose `serviceTimeMs` is the session length, the existing engine already gets it right:
  2000 slots held 1800s saturates just past the 1.11 joins/s Little's Law predicts, `status`
  moves healthy → queueing → saturated across that boundary, and the headline `system.p99`
  stays at 0.1s instead of the 2731s the `sync` version reported. Nothing in `simulation/`
  had to change to run any of that.

  So what is left is REGISTRY AUTHORING, which invariant 9 does not govern:

  - A held-connection component — same `service` archetype, param bounds that admit a
    session-length hold, and copy in connections and sessions rather than requests and
    service time.
  - A coordination-store component. This half survives, but as a copy problem rather than a
    modelling one: a `datastore` component carries the numbers fine, and what is wrong is
    that `cache.redis` is the only Redis-shaped thing in the registry while all three of its
    caveats — does not help writes, a stale hit is a hit, eviction bounds memory — are false
    of coordination state, which has no datastore behind it to be stale against.

  The `async` framing is worth writing into the held-connection component's own summary when
  it is authored. It is the whole difference between an honest headline and a nonsense one,
  and nothing in the UI would lead somebody to it.

  **Authored 2026-08-17. One half shipped, the other was built and deleted, and the engine
  change was back on after all — for a reason neither diagnosis above had found.**

  `compute.realtime` ships: `service` archetype, an `async` inbound default, connection and
  lifetime params in the ranges a session actually occupies, and the framing note above in
  its summary and caveats where a user meets it. `realtime.held-connection-sync` argues
  with a `sync` edge into one and offers the flip as a one-click fix — the first rule that
  argues with a DEFAULT rather than with a mistake, since tripping it takes setting the edge
  back by hand.

  **The engine really did have a hole, just not the one that was looked for.** "Nothing in
  `simulation/` had to change" held only because the probe stated `rpsPerReplica` too.
  Utilisation is `offered / (replicas × rpsPerReplica)` and `concurrency` never enters it,
  so a component whose ceiling is slots had no way to say so: three configs with true
  ceilings of 0.56, 1.11 and 0.28 joins/s all reported identically, and a connection-count
  dial would have moved nothing. `withSolverDefaults` now derives the missing rate as
  `concurrency / serviceTimeMs` when a component states no `rpsPerReplica`. Blast radius is
  zero by construction — every other shipped component states one, and `overriddenCapacity`
  can only set that field, never remove it — and `solver-parity.test.ts` confirmed it,
  unchanged.

  **The coordination store was authored and then deleted the same day.** The test it failed:
  does it have a different KIND of ceiling? The realtime component does — slots held, a
  different unit, which is what forced the engine change. The coordination store does not.
  Strip its prose and it is `storage.nosql` with different numbers and no sharding: same
  archetype, same unit, nothing inexpressible without it, and the same SPOF rule already
  fires on the alternative. It is a USAGE PATTERN of an engine rather than a kind of thing,
  and the corpus is generic across engines on purpose. Its one real insight was kept where
  it costs nothing — a fourth caveat on `cache.redis` saying that lock, counter and session
  load is all misses, so modelling it there hides most of it behind the hit rate.

  **What the attempt did surface is a live gap, and it is not about Redis.** The model has
  no notion of a WRITE-SERIALISING PRIMARY: `nominalRps = rpsPerReplica × replicas`
  everywhere, so three read replicas triple your write throughput. `storage.sql` ships today
  with both halves of the contradiction in one sentence — "a single-writer relational store
  … capacity here scales with replicas the way any unsharded component's does". The fix has
  a natural home rather than needing an archetype: load is already a per-segment vector
  (invariant 2), `TrafficSegment.kind` already separates reads from writes, and the solver
  already spends that distinction on caches, since "a cache absorbing writes" was one of the
  three collapses the multi-segment work fixed. A capacity flag pointing the same mechanism
  at a datastore would let write segments take `rpsPerReplica × 1` while reads keep
  `× replicas`. ~~Unscheduled, and it moves solver numbers, so it needs sign-off before it is
  taken.~~ **Taken 2026-08-17, signed off, and it needed no schema field.**

  `writeCostMultiplier` charges a write to every replica rather than spreading it, so
  `utilisation` divides `reads + writes × replicas` rather than the plain total.
  `offeredRps` still reports what arrived — the weight is on the charge, not on the rate —
  and `effectiveRps` keeps the leader bound and the skew penalty it already carried, which
  is why this is arithmetic rather than a second notion of capacity.

  No schema field, because `shardCount` already distinguishes the case: `storage.sql`
  declares no `sharding` block and the other three datastores shard at four. It is the
  corpus's only unsharded datastore and so the only shipped component whose numbers move —
  four replicas under 20% writes go from 62.5% healthy to 100% saturated, which is the
  structural fact its own summary asserted while the arithmetic denied it. That summary is
  corrected, and it gained the caveat it always owed.

  **Parity is unchanged for three independent reasons**, any one sufficient: the corpus
  holds no unsharded datastore, `buildDefaultWorkload` declares a single read segment, and
  every case runs its store at one replica. Recorded in the parity header.

  **The first version was wrong and a property test caught it.** Charging writes on sharded
  stores too double-counts the leader bound, which already stops replicas past one-per-shard
  adding capacity for anything: a four-shard store went from 83% to 100% utilisation when
  replicas went 4 → 8 under unchanged load — adding a machine increasing the work. The
  restriction to `shardCount === 1` is load-bearing, and "utilisation never rises with
  replicas, for every component at four write shares" is now asserted across the whole
  registry rather than at the examples someone thought of.

- ~~**Accessibility, measured for the first time (2026-08-18).**~~ — **measured and
  closed the same day.** Axe runs over every story and is set to `test: "error"`: a
  violation fails the suite, and therefore CI. It started at `"todo"` because this app had
  never been measured and starting at `"error"` on a fresh backlog offers two bad options —
  a permanently red check, or disabling rules to get green. The backlog was cleared by
  fixing it rather than by editing that line.

  Two findings, both in the app rather than in a story.

  **`aria-dialog-name` — every popover.** `PopoverContent` renders with `role="dialog"`,
  so the legend, the traffic control, the findings summary and the comparison panel each
  announced as an unnamed dialog. Each now carries an `aria-label`. _(An earlier draft of
  this entry said the fix was to point `aria-labelledby` at each panel's existing
  `PopoverTitle`. That was wrong: none of the four uses `PopoverTitle`, and none has a
  heading at all — these panels are deliberately dense, so a visible title would have been
  a design change rather than an accessibility fix.)_

  **`color-contrast` — the destructive button.** `variant="destructive"` measured
  **4.32:1** against the 4.5 floor. The cause was not the token: `globals.css` defines
  `dark` as `&`, so `dark:bg-destructive/20` applied unconditionally and beat the
  `bg-destructive/10` base, putting `--destructive` on a 20% tint of itself. The `dark:`
  overrides are gone from both `button.tsx` and `badge.tsx` and the tint is 10%.

  This is the variant the contrast pass of 2026-08-17 did not measure — that work raised
  the text tiers and the status ramp, and a button whose background is derived from its own
  foreground is not a pair anybody thinks to check. Worth noting for the next measurement:
  **Tailwind v4 composites opacity in oklab**, so an sRGB model of `bg-x/20` disagrees with
  what axe reads off the page. Measure, do not compute.

  Four further violations were artefacts of the stories themselves — unlabelled inputs, an
  unnamed icon trigger — and are fixed. `region` stays disabled: it fires on every story by
  construction, since a story renders one component with no page around it.

- Team mode and the ownership layer — the paid version, and the least explored. **Narrowed
  by Phase 14, not closed by it:** a _design_ now has collaborators and roles, which is the
  per-document half. Org-level ownership, team accounts and anything billed stay unscheduled
- ~~Import from a repo, IaC or OTel~~ — **narrowed and scoped as Phase 8** (Kubernetes
  manifests) **and Phase 10** (OTel traces), both closed. Terraform and source analysis
  stay unscheduled — see `docs/roadmaps/08-import-from-kubernetes-manifests.md` and `docs/roadmaps/10-import-from-opentelemetry-traces.md`
- LLM narration and grading. Explains and grades only; it never touches numbers
- ~~Registry validator CI~~ — landed early, as schema checks rather than a
  separate script. A contributor now sees the failure at build, not in review
- ~~Accounts and cloud save~~ — landed in Phase 1.5, well ahead of where a
  product-driven order would have put them
- ~~Sync and conflict resolution. Cloud save is explicit save/open, last write
  wins, and there is deliberately no CRDT~~ — **mostly landed across Phases 16 and 17,
  never as a phase of its own (struck 2026-08-17).** Every clause of the original had
  stopped being true: save is autosave rather than explicit save/open, and a write carries
  `expectedTip` so a moved log is refused with `"stale"` rather than overwriting. The
  client adopts the newer document itself and says so, instead of asking for a reload, and
  a dropped socket resumes through a bounded command buffer that admits when it cannot say
  what was missed. No CRDT, still deliberately — the locks are what make one editor per
  node enough.

  **The destructive half is closed too (2026-08-17).** A 409 used to be recovered by
  adopting the newer document and discarding whatever this client had not saved — its own
  comment admitted it, "unsaved edits here are gone", which is an odd thing for a document
  editor to say. `rebasedPatch` replays instead: seed to the server's document, then apply
  each unsaved command on top in the order it was made. What survives keeps its meaning,
  and what cannot be replayed is named rather than swallowed, because a command that
  vanishes quietly is the same failure in a politer form.

  Three details worth keeping. A dropped command does NOT stop the ones behind it — they
  are independent edits sharing a queue, and refusing the rest because one named a deleted
  node would throw away work for no reason. Replayed entries are renumbered above the
  server's tip, which is what keeps the next `expectedTip` correct rather than spuriously
  stale. And the message moved: the save path knows a write was refused and is the one
  place that cannot know what it cost, so the reporting lives where the answer is.

  Still not a merge and still no CRDT — two people on the same node resolve by whose write
  lands second, which is what the locks are for.

- ~~Sharing a design _to_ an account, as opposed to via a link~~ — **shipped as Phase 14**
  (struck 2026-08-17; the phase says it closes this entry and the entry was never struck)
- ~~Open-sourcing the schema as a format others build on~~ — **declined, 2026-08-07.**
  The schema-as-standard bet needed external adoption of the file format itself — a
  higher bar than registry-as-moat, whose evidence was already negative three phases in.
  See `docs/evidence/design-doc.md` §2. Whether the repo goes open at all, on credibility and portfolio
  value alone, was settled later as ADR-016

- ~~**Deploy a design to a provider, directly from KZKT**~~ (raised 2026-08-19) —
  **resolved the same day, into the git-native arc.** The reverse-the-arrow version won:
  deployment happens in the user's own pipeline via GitOps, as the arc's final slice,
  and rungs 3–4 (KZKT holding credentials and applying) are deferred indefinitely. The
  tension recorded below was real and is what shaped the answer — kept as the record.
  `docs/evidence/git-native.md`. The original entry: take the thing
  on the canvas and stand it up on AWS, or somewhere like it. Recorded as raised, and it is
  the one backlog entry that argues with the project's own positioning rather than merely
  being large — so the tension goes here beside it rather than being discovered later.

  **What it collides with.** `CLAUDE.md`'s first paragraph AS IT READ THEN: a reasoning tool,
  not a sizing tool, good enough to find a retry storm and not good enough to say twelve
  instances or fourteen, and _never let the UI imply otherwise_. That disclaimer was retired
  on 2026-08-31 and this entry is kept as written, because the argument below survives the
  claim it leaned on — and one of its observations became load-bearing on the way out.
  "Nothing in a `Design` names a region" was filed here as a reason not to deploy; it is now
  also the measured reason the tool cannot size a distributed system, since a cross-region
  sync chain is priced at exactly what an in-rack one is. Deploying is the strongest possible
  implication otherwise. The moment a design provisions something, every number in it
  becomes a claim about production — and these numbers are deliberately not that. The
  failure mode the positioning was written to avoid is someone checking a figure against
  reality; deploying doesn't just invite that check, it makes reality the figure.

  **And what the model does not contain.** Seven archetypes, on purpose (invariant 9) —
  `datastore` is RDS and DynamoDB and Aurora and neither. Nothing in a `Design` names a
  region, an AZ, a VPC, a subnet, a security group, an IAM role, an image, a secret or a
  health check, and all of them are required to stand anything up. So this is either
  inventing every one of them behind a default, which is how a stack ends up broken or
  open to the world, or putting them in the schema — at which point KZKT is an IaC tool
  with a diagram attached, competing with Terraform and Pulumi and CDK on their ground
  rather than on the solver, which is the only ground it wins on.

  **The version that keeps the value and drops the collision: reverse the arrow.** Phase 8
  imports Kubernetes manifests and Phase 10 imports OTel traces; Phases 12 and 13 can prove
  a fix and apply it. What is missing is the way back out — the fix written to the manifests
  it came from, as a patch. "Set a timeout of 340ms on `checkout → search`" is a change to a
  field the solver actually reasoned about, in a file the user already owns, and handing it
  over as a diff provisions nothing and claims nothing the engine cannot support. It closes
  the import loop instead of opening a deployment one, and it is a phase rather than a
  product pivot.

  If deployment is still wanted after that, the honest shape is **scaffold, never deploy**:
  emit a starting-point stack the user reads, owns and applies themselves, labelled as a
  starting point everywhere it appears. Even that needs the positioning re-argued on the
  record first — the same way the pitched camera and local-only mode were — because it is a
  change to what the tool claims, not a feature added to what it claims today.

- ~~**Make the repository public, after the audit points**~~ (raised 2026-09-14, in the review of
  the product audit) — **scheduled 2026-12-07 as Phase 63**, and the licence review is answered
  by ADR-041. The entry stays as written, as the record. It was **parked.** ADR-016 decided to
  open everything under a split licence, and the repository is still private. On 2026-09-14 the
  product owner decided to open it fully, with no separate package for the CLI. The audit points
  come first. Then come a readiness pass and a licence review. After both, the product owner
  changes the visibility.

  **The readiness pass.** Each item is true on 2026-09-14.

  - Nobody ran a secret scan on the 1,145 commits. Only `.env.example` and
    `.env.test.example` ever went into git as env files.
  - `SECURITY.md` does not exist, and the git proxy is "a security surface" (ADR-030).
  - Each commit names the author's personal email, and that email becomes public with the
    history.
  - The screenshots in `docs/evidence/` must hold nothing private.
  - No workflow uses `pull_request_target`, so no secret reaches a pull request from a fork.

  **The CLI without npm.** npm and `npx` cannot install a package from a subfolder, and
  `packages/kzkt/dist/` is not in git. So a release workflow builds the package on a version tag
  and attaches the `npm pack` output to a GitHub Release. The starter's gate installs from that
  file (A63). ~~The template `Dovalization/kzkt-designs-starter` must exist too.~~ _Replaced
  2026-12-15: the template is the folder `designs-template/` of this repository, and a team copies
  it into a new designs repository. No template repository exists._

  **The licence review.** ADR-016 gives Apache-2.0 to `packages/kzkt/` and AGPL-3.0 to the app,
  and the product owner asked about MIT. The question that decides it: must the licence stop a
  another project that hosts a closed, changed copy of the app? If yes, the split stays. If no,
  Apache-2.0 for everything supersedes ADR-016.

  No production dependency is copyleft, so each option stays open. One author holds every
  commit, so a change of licence is free today. After the first outside contribution, it needs
  each contributor's consent or a contributor licence agreement. So the licence comes before the
  repository opens.
