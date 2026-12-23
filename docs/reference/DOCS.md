# Documentation standard

**Canonical for how to write and keep a doc.** It defers to `GLOSSARY.md` for the name of each
domain term, and to `STE-TERMS.md` for the rules of the language.

This standard applies to each new file from its approval on 2026-12-12. It does not start a rewrite of
an old file. An old file follows it when an edit touches the part it governs.

## 1. The header block

The first lines under the title say what the file is. Use the form for its kind.

| Kind         | Folder             | Header                                                                                                   |
| ------------ | ------------------ | -------------------------------------------------------------------------------------------------------- |
| Reference    | `docs/reference/`  | `**Canonical for <subject>.**`, and what it defers to. No date: a reference is true now, or it is wrong. |
| Decision     | `docs/adr/`        | The front matter of today: `status`, `date`, `supersedes`, `superseded_by`.                              |
| Phase record | `docs/roadmaps/`   | `**Built <date>. Closed <date>.**` A record is true on its dates.                                        |
| Evidence     | `docs/evidence/`   | `**Date:** <date>. **Status:** <a scope, a measurement, or decided in ADR-NNN>.`                         |
| Changelog    | `packages/kzkt/`   | One section for each version, with its date.                                                             |
| Case study   | `docs/case-study/` | One article, and the design file it uses beside it. Plain English (§7).                                  |

A reference file names what is canonical for its subject. It does not name what is canonical for
another subject.

## 2. Superseded text

- **A whole file:** a quoted block at the top, which starts
  `> **Superseded <date> by <link>, and kept as the record.**` Then one sentence says what to read
  now. `docs/evidence/design-doc.md` is the model.
- **A decision:** `status: superseded` and `superseded_by` in its front matter. Each table that lists
  decisions changes in the same commit.
- **A paragraph or an item:** strike it with `~~` and add one dated line in italics that says what
  replaced it. Do not delete it.
- **A dated paragraph that a later change contradicts** is struck or edited in the same commit as
  that change.

## 3. Numbers are addresses

Never renumber a section or a numbered item. Tests, code and other docs cite them, and `MODEL.md` and
`FORMAT.md` most of all. A new section goes at the end. A removed section keeps its heading, with one line: `Removed <date>: <reason>.`

## 4. Names of files and headings

- **New files:** lowercase, words joined by hyphens. Phase records are `NN-<slug>.md`, decisions are
  `NNN-<slug>.md`, and evidence notes are `scope-<subject>.md`. The root files keep their usual names.
  An old file keeps its name, because a rename breaks its links.
- **Headings:** ten words at most, and the structural labels of `STE-TERMS.md` exactly.
- **No heading starts with the full text of another heading in the same file**, if a script reads
  that file by heading. `GLOSSARY.md` had "Words to avoid" and "Words to avoid in prose", and the STE
  checker reads the second. The first is now "Words to avoid across contexts".
- **A script that reads a doc by heading fails when it finds nothing.** An empty list that passes is
  a rule that matches nothing.

## 5. Vocabulary

`GLOSSARY.md` decides each domain name, with one row for each term. A doc uses the name of the row
and does not define the term again. `STE-TERMS.md` keeps the STE rules and the words that are not
domain terms. Where a word is in both, it gives a link to the glossary row.
The row "A person has one word" in `GLOSSARY.md` decides the names for a person: the user, the reader, the product owner.

## 6. Change the doc in the same commit

| When a commit…                                              | …it also changes                               |
| ----------------------------------------------------------- | ---------------------------------------------- |
| adds a sign-off to `tests/simulation/solver-parity.test.ts` | a line in the changelog                        |
| raises a format version                                     | the version passage of `FORMAT.md`             |
| changes `src/proxy-exemptions.ts`                           | the route list of `SECURITY.md`                |
| starts a phase                                              | its row in the phase table of `ROADMAP.md`     |
| adds a file to a folder that a doc lists                    | that list, or the list becomes the folder name |

## 7. Language

New text is in Simplified Technical English (ASD-STE100), with the project terms of `STE-TERMS.md`,
en-GB spelling. `pnpm check:ste` reports 0.

**Two files are the exception: the case study, and the article on how the project was built.**
The case study is `docs/case-study/black-friday.md`. The article is `docs/how-it-was-built.md`. The value of each is the argument, and STE removes the clauses that carry an
argument. Each keeps en-GB spelling, the names of the glossary and the accuracy rule: each figure comes
from `MODEL.md` or a test. The STE check excludes the two files by name, and no other file. A test in
`scripts/check-ste-terms.test.ts` holds the list.
