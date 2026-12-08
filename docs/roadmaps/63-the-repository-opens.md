# Phase 63 — the repository opens

**Status:** scoped 2026-12-07, not started. It starts when Phases 56, 59, 55 and 62 close.

**Goal:** the repository is public on GitHub, and a stranger who opens it can understand it,
run it and use the board.

## Why now

On 2026-12-07 the product owner decided that KZKT is a showcase and a tool, and that it opens
when four phases close. The other queued phases, 58, 60 and 61, can follow it. Before that
decision, `ROADMAP.md` parked this work behind all of the phases from the product audit.

## What the product owner decided

| Subject              | Decision                                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| What KZKT is         | A showcase and a tool, not a hosted product                                                                    |
| The licence          | Apache-2.0 for every file (ADR-041)                                                                            |
| Contributions        | Issues are welcome. Pull requests are not accepted yet, so no CLA and no DCO are needed                        |
| A visitor            | Uses the board with no account, through Phase 62 (ADR-042)                                                     |
| The email in history | Each of the 1,237 old commits names the personal email. That stays. New commits use the GitHub noreply address |
| The AI workflow      | The repository shows it openly. A review of `CLAUDE.md` and the docs comes first                               |

## What is done already

| Work                                                                   | Where               |
| ---------------------------------------------------------------------- | ------------------- |
| One licence, Apache-2.0                                                | `d6a6e3a5`, ADR-041 |
| A clone runs with `AUTH_SECRET` and `DEV_SIGN_IN=1`, and no GitHub App | `195637ff`          |
| The unbuilt share-link schema is deleted                               | `1abdd7ae`          |
| This repository commits with the noreply address                       | local git config    |
| No workflow uses `pull_request_target`                                 | checked 2026-12-07  |

## Steps

1. **The secret scan.** Scan each commit in the history with gitleaks or trufflehog. Only
   `.env.example` and `.env.test.example` went into git as environment files.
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
   the main technical points, and how to run it. `MODEL.md` and the ADRs hold the depth.
7. **The root of the repository.** Move
   `compass_artifact_wf-36a92f12-8385-55e6-9f35-643d2011a986_text_markdown.md` and
   `research-round-2-citation-verification.md` into `docs/evidence/`. Rename the root package
   from `kzkt` to `kzkt-app`, because the engine package has the same name.
8. **The CLI release.** npm cannot install a package from a subfolder. A workflow builds the
   package on a version tag and attaches the output of `npm pack` to a GitHub Release. The
   template `Dovalization/designs-starter` must exist, and the gate of the starter installs
   from that file (A63).
9. **The page on GitHub.** A description and topics for the repository.
10. **A test with hostile values.** Each numeric param gets NaN, Infinity, a negative value and
    a very large value. Each solve must return finite figures, or a finding that names the param.
    Invariant 6 then has a test, before strangers can open issues. _(Added 2026-12-07.)_
11. **The switch.** The product owner makes the repository public.

## Done when

- The secret scan finds nothing. Or each finding is gone from the history, and a new secret
  replaces each old one.
- Each finding of the review is fixed, or the product owner accepts it.
- `SECURITY.md`, `CONTRIBUTING.md` and both issue templates exist.
- A clone runs with the steps in the README and nothing else.
- A GitHub Release holds the CLI, and the starter template installs it.
- Each numeric param, at a hostile value, gives finite figures or a finding.
- The repository is public.

## Questions

- **A case study.** One article about the solver could show the work better than 159 documents.
  It is not a condition for this phase.
