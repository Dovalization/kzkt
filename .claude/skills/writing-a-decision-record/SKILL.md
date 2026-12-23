---
name: writing-a-decision-record
description: How to write an architecture decision record in docs/adr, and how to reverse one. Covers whether a decision belongs in a record at all, the template and its front matter, the costs a record must name, superseding a record rather than editing it, and the three tables and the test that must change with it. Use when recording a new decision, reversing or narrowing one that a record holds, or changing a record's status. Not for a reference doc or a phase record (writing-docs), or for what a phase shipped (docs/roadmaps).
---

# Writing a decision record

`docs/adr/README.md` is canonical for decision records: what belongs there, the naming, the
status values, the front matter and the sections. `docs/adr/TEMPLATE.md` is the file to copy.
This skill is the procedure around them.

## 1. Before you write

- **Search the records first.** `docs/adr/README.md` has an index. If a record already holds the
  question, a change to the answer is a reversal (section 4), not a new decision. Do not
  reopen a settled decision without saying so.
- **Apply the two tests in the README, "What belongs here".** Somebody can reasonably choose
  otherwise, and the reasoning outlives the change. A decision that fails either test goes in a
  reference doc, a phase record or the commit message.
- **A decision that the product owner takes is theirs to state.** Write what they decided, and
  ask before you decide on their behalf.

## 2. Write it

1. Copy `docs/adr/TEMPLATE.md` to `docs/adr/NNN-<slug>.md`. The number is the next one after the
   highest in the folder. Never reuse a number.
2. Fill the front matter: `status`, `date`, `deciders`, `related` and `tags`. The README,
   "Frontmatter", has an example.
3. Write **Context**, **Decision** and **Consequences**. They are required.
   - The title states the decision as a statement.
   - **Decision** is one paragraph, in the present tense. A decision that needs three paragraphs
     is two records.
   - **Consequences** names the costs. A record that lists only benefits is advocacy.
4. Fill **Alternatives considered**, with why each option lost. A record with no alternative
   fails the first test in section 1.
5. Cite another record by its id, such as `ADR-010`, not by its path. An id survives a move.

The README, "Writing", gives the language: Simplified Technical English, en-GB. Use the
writing-docs skill for the checkers. `pnpm check:ste` does not read `docs/adr/`, so run the full
checker on the new file yourself.

## 3. The tables that change in the same commit

- Add a row to the index in `docs/adr/README.md`, with the status.
- If the decision belongs in a table of `ROADMAP.md`, "Design decisions", add it there.
- `tests/docs/roadmap-adr-tables.test.ts` reads the tables of `ROADMAP.md` against the records. Run
  it. No test reads the index in `docs/adr/README.md`: check that row yourself.

## 4. Reverse a decision

**Never edit a record into agreement, and never delete one.** A superseded record is the evidence
that somebody asked the question before, and the reason the answer changed.

1. Write a new record that states the new decision and what it reverses.
2. On the new record, set `supersedes: "ADR-NNN"`. On the old record, set `status: superseded`
   and `superseded_by: "ADR-MMM"`. Write both, so that the pair reads from either end. Change
   nothing else in the old record.
3. In the index of `docs/adr/README.md`, mark the old row `superseded` by the new record.
4. In `ROADMAP.md`, "Design decisions":
   - Add a row to the table of reversed decisions.
   - Change the count in the sentence above that table.
   - Remove the old record from the other two tables and from the prose. They name only records
     that stand.
5. Run `tests/docs/roadmap-adr-tables.test.ts`. It checks the two records of step 2 and the changes
   of step 4. No test reads the index of step 3: check that row yourself.

## 5. Narrow a decision

When the new decision replaces only part of the old one, the old record stays `accepted`.
ADR-044 and ADR-038 are the example.

1. The new record names the old one under `related`.
2. The old record gets one line under **References**: "Superseded in part by ADR-MMM", and one
   sentence on what changed. Change nothing else in it.
3. Its row in the index of `docs/adr/README.md` reads `accepted`, in part superseded by the new
   record.

## 6. Other places that state it

A decision that a record holds can also be in `CLAUDE.md`, an invariant or a reference doc.
Search for the old decision and change each place that states it in the same commit. A change to
`CLAUDE.md` needs the product owner's word.
