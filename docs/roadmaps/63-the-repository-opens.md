# Phase 63 — the repository opens

**Status:** scoped 2026-12-07, and rescoped 2026-12-09. ~~Not started. A step that reads no solver
figure can start now. The switch waits for Phases 56 and 62.~~ _Updated 2026-12-16: the switch
started. Steps 3 to 7 and 10 to 13 are done, and step 0 had a rehearsal. The switch does step 0,
then steps 1, 8, 9 and 14. Phase 56 closed on 2026-12-09, and Phase 62 was superseded on
2026-12-10._

**Goal:** the repository is public on GitHub, and a stranger who opens it can understand it,
run it and use the board.

## Why now

On 2026-12-07 the product owner decided that KZKT is a showcase and a tool, and that it opens
when four phases close. The other queued phases, 58, 60 and 61, can follow it. Before that
decision, `ROADMAP.md` parked this work behind all of the phases from the product audit.

On 2026-12-09 the product owner rescoped the phase, so that the repository opens soon. A visitor
judges the showcase by three things: the README, the board with no account, and the first files
that the visitor opens. Phase 55 no longer comes first, because a shipped starter has 8 nodes at
most.

## What the product owner decided

| Subject                          | Decision                                                                                                                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What KZKT is                     | A showcase and a tool, not a hosted product                                                                                                                                                     |
| The licence                      | Apache-2.0 for every file (ADR-041)                                                                                                                                                             |
| Contributions                    | Issues are welcome. Pull requests are not accepted yet, so no CLA and no DCO are needed                                                                                                         |
| A visitor                        | Uses the board with no account, through Phase 62 (ADR-042)                                                                                                                                      |
| The email in history             | The rewrite maps the author email of each old commit to the GitHub noreply address, and new commits use it too (2026-12-11)                                                                     |
| The AI workflow                  | The repository shows it openly. A review of `CLAUDE.md` and the docs comes first                                                                                                                |
| The history                      | No private name is in the public history. A rewrite keeps each commit, and the new history goes to a new repository (2026-12-09)                                                                |
| The profile of the product owner | The graph of contributions reads the author date and the email of each commit, so a new repository keeps it. The date of the repository is new, and the product owner accepts that (2026-12-09) |
| The case study                   | One article about the solver ships with the repository (2026-12-09)                                                                                                                             |
| The CLI release                  | It stays in this phase (2026-12-09)                                                                                                                                                             |
| Phase 55                         | It follows this phase (2026-12-09)                                                                                                                                                              |
| The fresh pass                   | Its first version is an agent with one task and no knowledge of the code (2026-12-09)                                                                                                           |

## What is done already

| Work                                                                   | Where               |
| ---------------------------------------------------------------------- | ------------------- |
| One licence, Apache-2.0                                                | `2f3235e3`, ADR-041 |
| A clone runs with `AUTH_SECRET` and `DEV_SIGN_IN=1`, and no GitHub App | `5615b500`          |
| The unbuilt share-link schema is deleted                               | `71508d58`          |
| This repository commits with the noreply address                       | local git config    |
| No workflow uses `pull_request_target`                                 | checked 2026-12-07  |

## Steps

0. **The history.** The files have no name of another project since `eea9054a`. The history
   still has such names. From 2026-09-02, 25 commits hold one in a file, and 4 hold one in the
   message. Some documents of that time are not in the files now. `git filter-repo` removes
   those documents and replaces each name, in each file and in each message. Three commits changed
   only those documents, and they go. Each other commit stays, with its author and its dates, and
   more than 500 commits get a new id. The tool also gives each id in a message its new value. A
   script then gives each id in the docs its new value, from the map that the tool writes. A
   rehearsal on a copy ran on 2026-12-09. It left no name in any file, message or path, and the same
   final tree. Each of the 168 ids in the docs resolves. The real run is the last change before the
   secret scan. The new history goes to
   a new repository on GitHub, and the old repository stays private. GitHub keeps a commit that
   no branch reaches, and a pull request can still show it. _(Added 2026-12-09.)_
1. **The secret scan.** Scan each commit in the history with gitleaks or trufflehog. Only
   `.env.example` and `.env.test.example` went into git as environment files. The scan reads the
   new history of step 0.
2. **The review.** Read `CLAUDE.md`, the docs and the 58 tracked images. Look for private
   details, for claims that are no longer true, and for text that reads badly in public. The
   images include the screens in `docs/evidence/testbeds/product-audit/screens/`.
3. **`SECURITY.md`.** The git proxy at `src/app/api/git/` is a security surface (ADR-030). The
   file says how to report a problem.
4. **`CONTRIBUTING.md`.** It says that issues are welcome and that the project does not accept pull
   requests yet.
   It gives the setup, and the changes that need an issue first: the solver, the file format
   and an ADR.
5. **The issue templates.** One for a defect. One for a figure that disagrees with a
   measurement: "I measured X, and KZKT says Y".
6. **The README for a visitor.** What KZKT is, the picture, a link to the board of Phase 62,
   the main technical points, and how to run it. `MODEL.md` and the ADRs hold the depth. Each
   claim about the error of a figure agrees with `MODEL.md` §8 and §9. The README of today says
   that the median errs in the safe direction, and `MODEL.md` §2.3 says that the p50 can be 14%
   low.
7. **The root of the repository.** Move
   `compass_artifact_wf-36a92f12-8385-55e6-9f35-643d2011a986_text_markdown.md` and
   `research-round-2-citation-verification.md` into `docs/evidence/`. Rename the root package
   from `kzkt` to `kzkt-web`, because the engine package has the same name.
8. **The CLI release.** npm cannot install a package from a subfolder. A workflow builds the package
   on a version tag and attaches the output of `pnpm pack` to a GitHub Release. ~~The template
   `Dovalization/kzkt-designs-starter` must exist, and the gate of the starter installs from that file
   (A63).~~
   _Replaced 2026-12-15. The template is the folder `designs-template/` of this repository. A team
   copies it into a new designs repository, and its gate downloads `kzkt.mjs` from the release
   (A63). No template repository exists._ _(Workflow built 2026-12-09:
   `.github/workflows/release.yml`. The release holds two files, and nothing goes to the npm
   registry. `kzkt.mjs` is the CLI with its dependencies inside, for a user with Node and nothing
   else. The tarball is the package, for `import "kzkt"`. The workflow
   runs both outside the checkout before it makes the release. The dry run found that `npm pack`
   keeps the `exports` that name the TypeScript source. Only pnpm applies `publishConfig`, so the
   tarball of `npm pack` runs the CLI and fails `import "kzkt"`. The tag and the release wait for
   the new repository. The template does not exist yet. `kzkt solve` was added on the same day. It
   prints the figures of a design, as text for people. `kzkt explain` was added too. It prints the
   paragraphs that explain a finding.)_
9. **The page on GitHub.** A description and topics for the repository.
10. **A test with out-of-range values.** Each numeric param gets NaN, Infinity, a negative value and
    a very large value. Each solve must return finite figures, or a finding that names the param.
    Invariant 6 then has a test, before strangers can open issues. _(Added 2026-12-07. Built
    2026-12-09: `tests/simulation/out-of-range-values.test.ts`, and the solve bounds its input, `MODEL.md` §0.)_
11. **The case study.** One article about the solver, in the repository, with a link from the
    README. It says what the solver computes, how the event simulation measures its error, and
    what is still wrong. Its figures come from `MODEL.md` §9, after item 26 of §8 is repaired.
    _(Added 2026-12-09.)_
12. **The look.** Open each starter on the route of Phase 62, on the deployed app. Move the
    traffic to each tick of the slider, select a node and an edge, and apply a fix. The product
    owner decides each thing that looks wrong: a repair, or a limit that stays. A74 is on the
    list. _(Added 2026-12-09.)_
13. **The fresh pass.** This is the fresh pass that Phase 59 left. Its first version is an agent
    with no knowledge of the code or of the docs. It gets one task and the link from the README.
    It reports each place where it stopped, as a usability audit. The product owner decides
    each finding, and then decides if a person repeats the pass before the switch. A second
    half, after a sign-in, can close JOURNEYS D1.1, and it does not block the switch.
    _(Added 2026-12-09.)_
14. **The switch.** The product owner makes the repository public.

## The order

Steps 3, 4, 5, 7, 8 and 10 read no solver figure, so they can start before Phase 56 closes. The
rehearsal of step 0 can start too. Steps 6, 11 and 12 wait for the figures of Phase 56 and for the
route of Phase 62. Step 13 follows them. The real run of step 0 comes after each other change.
Then step 1 scans the new history, step 9 describes the new repository, and step 14 is the
switch.

## Done when

- The secret scan finds nothing. Or each finding is gone from the history, and a new secret
  replaces each old one.
- Each finding of the review is fixed, or the product owner accepts it.
- `SECURITY.md`, `CONTRIBUTING.md` and both issue templates exist.
- A clone runs with the steps in the README and nothing else.
- A GitHub Release holds the CLI, and the starter template installs it.
- Each numeric param, at an out-of-range value, gives finite figures or a finding.
- No commit of the public history holds a private name. A search of each file and of each
  message of each commit finds none.
- Each id of a commit in the docs names a commit of the public history.
- The case study is in the repository, and the README has a link to it.
- The product owner decided each finding of the look and of the fresh pass.
- The repository is public.

## Questions

- ~~**A case study.**~~ From 2026-12-09 it is step 11.
- ~~**A solve that throws (A88).**~~ On 2026-12-09 the product owner chose the small error screen
  first. `src/app/error.tsx` shows the error and four ways out. The full repair through the worker
  is still open.
- **Where the case study lives.** In the repository, in `docs/`, in a file called case-study.md that is not written yet. A copy on a site can come later (decided 2026-12-10).
  _Updated 2026-12-16: it is `docs/case-study/black-friday.md`, and the README links to it._
- **What points at the new repository.** The Vercel project, the remote of each clone, and the
  template `Dovalization/kzkt-designs-starter`. _Updated 2026-12-15: no template repository exists.
  The folder `designs-template/` and its links name this repository._
- **The task of the agent in the fresh pass.** The product audit gave its agent option W of the
  feed.
