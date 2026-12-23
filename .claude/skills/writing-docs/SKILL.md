---
name: writing-docs
description: How to write or change a document in this repository, and check it. Covers which standard governs a doc, Simplified Technical English with the project terms, the prose check and the full checker, the two plain English files, the docs that tests read, and how to edit MODEL.md. Use when writing or editing a Markdown file under docs/, a root file such as README.md or CONTRIBUTING.md, or a skill. Not for a decision record's procedure (writing-a-decision-record), for code comments (code-style.md), or for what the solver models (changing-the-solver).
---

# Writing docs

`docs/reference/DOCS.md` is canonical for how to write and keep a doc. `docs/reference/STE-TERMS.md`
is canonical for the language. This skill is the procedure. Each step names the file that holds
the rule.

## 1. Read first

- `docs/reference/DOCS.md`. It gives the header block for each kind of doc (§1), superseded
  text (§2), and numbers as addresses (§3). It also gives the names of files and headings (§4),
  and the docs to change in the same commit (§6).
- `docs/reference/STE-TERMS.md`: en-GB spelling, the approved terms, the extra rules KZ-1 to KZ-8,
  and the heading rules.
- `docs/reference/GLOSSARY.md` for the name of each domain term. Use the name of its row, and do
  not define the term again (DOCS.md §5). A term the glossary does not have is a question, not a
  choice.
- DOCS.md §5 also names the file that decides the words for a person: the user, the reader, the
  product owner.

## 2. Which text the standard governs

- **New text** follows DOCS.md and is in STE (DOCS.md §7).
- **An old file** follows the standard only where an edit touches the part it governs. The
  standard does not start a rewrite.
- **The records keep their words:** `docs/adr/`, `docs/roadmaps/` and `docs/evidence/`. Do not
  rewrite a record into the words of today. Supersede it instead (DOCS.md §2).
- **Two files are plain English, not STE:** the case study and the article on how the project
  was built. Their value is the argument, and STE removes the clauses that carry it. They keep
  en-GB spelling, the glossary names, and the accuracy rule: each figure comes from `MODEL.md` or
  a test. DOCS.md §7 names them, and `plainEnglishFiles` in `scripts/check-ste-terms.ts` is the
  list that the check uses.

## 3. Check it

- `pnpm check:ste <file>` is the check of this repository, and `pnpm check` runs it on every
  file in scope. It must report 0.
- The full ASD-STE100 checker is the `simplifying-technical-english` skill. You install it apart
  from this repository. `STE-TERMS.md` gives the command, with `--terms` pointing at that file.
  It cannot check meaning, spelling, or the extra rules: read the result yourself.
- Report what you did not fix. Name a sentence that carries a distinction STE cannot hold. Do
  not delete it.

## 4. Docs that tests read

A commit that changes a Markdown file runs the tests that read Markdown by path. `.husky/pre-commit`
names them, and `CONTRIBUTING.md` lists them.

- `tests/docs/docs-links.test.ts`: each relative link resolves.
- `tests/docs/docs-citations.test.ts`: a citation such as "`MODEL.md` §9.3" names a section that exists.
  This is one reason never to renumber (DOCS.md §3).
- `tests/event-simulation/error-table.test.ts` reads `MODEL.md` §7 and §9.2.
- `scripts/check-ste-terms.test.ts` reads the glossary. `scripts/check-code-style.test.ts` reads
  the glossary and the context map in `strategic-ddd.md`.

A script that reads a doc by heading must fail when it finds nothing (DOCS.md §4). Do not give
two headings in such a file the same start.

## 5. Editing MODEL.md

- Edit it with plain string replacement. A regular expression that allows any whitespace between
  words can backtrack for minutes on its padded tables.
- `error-table.test.ts` counts the rows of §7 (`LIMITATION_COUNT`). A commit that adds or removes
  a §7 row changes that count in the same commit. A row of the §9 table changes by the procedure
  in MODEL.md §9.3, with the product owner's sign-off.
- Run `tests/event-simulation/` and `tests/docs/docs-citations.test.ts` after any edit to §7 or §9.
- For a change to what the solver models, use the changing-the-solver skill.

## 6. Before the commit

- Check the table in DOCS.md §6: some changes need a second doc changed in the same commit.
- A heading has ten words at most, and a structural label is used exactly as `STE-TERMS.md`
  gives it.
- Nothing about another product goes in a public file.
