# STE project terms

**Canonical for the STE rules and the words that are not domain terms.** It defers to `GLOSSARY.md` for the name of each domain term.

The project terms for this repository. They extend the `simplifying-technical-english` skill,
and they win where the two conflict. The skill finds this file with Glob `**/STE-TERMS.md`.

Run the check of this repository on a file:

```
pnpm check:ste <file>
```

The check reports each phrase of the `Do not use` column in the table "Words to avoid in
prose" of `docs/reference/GLOSSARY.md`. It also reports each Latin abbreviation (KZ-5) and each
heading of more than ten words.

The full ASD-STE100 checker is the `simplifying-technical-english` skill. You install it apart
from this repository, and you run it with this file:

```
python3 <skill directory>/scripts/check-ste.py --terms docs/reference/STE-TERMS.md <file>
```

The full checker reads the `Term` and `Meaning` table below. It does not check the spelling, the
extra rules or the heading rules. Apply those yourself.

## Contents

- [Spelling](#spelling)
- [Approved terms](#approved-terms)
- [Extra rules](#extra-rules)
- [Headings](#headings)

## Spelling

en-GB, through every document, string, identifier and storage key.

Source: `docs/roadmaps/47-a-palette-you-summon.md`, section 5 ("No spelling fork"), and
`docs/adr/README.md`, section "Writing".

ASD-STE100 rule 1.7 names American English. The rule exists so that one document set uses ONE
spelling, not because American English is correct. This project already had a convention, so
it satisfies the rule by keeping en-GB.

## Approved terms

Terms specific to this project. Each has one meaning.

| Term                  | Meaning                                                                                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| arrange               | The command that computes a new layout for the selected cards. Noun and verb.                                                                                                                       |
| availability zone     | One data centre in a cloud region. Not a trust zone.                                                                                                                                                |
| backlog               | Work that waits in front of a node because the node cannot start it yet. The inspector row of that name. See the [glossary row](GLOSSARY.md#capacity-and-threads).                                  |
| bend                  | A corner in an edge that the user put there with a segment drag.                                                                                                                                    |
| board's (the board's) | An end whose side and port the board chose. The board can choose again when that card moves.                                                                                                        |
| bug                   | A fault in the app or the CLI: it does not do what its text says. A known error of the solver model is a defect, as `docs/reference/MODEL.md` says.                                                 |
| carry                 | The gesture that moves a selection of cards as one. Noun and verb.                                                                                                                                  |
| consumer              | A service that reads messages from a queue or an event stream.                                                                                                                                      |
| coverage matrix       | A table that says which audit design uses each component, rule and edge setting.                                                                                                                    |
| decision maker        | The persona who chooses between two or more designs of their own system before the team builds one. Not the product owner.                                                                          |
| decision pair         | Two designs of one system that differ only in the part under decision.                                                                                                                              |
| dot                   | The mark a card shows for one port while an edge is in the air. See the [glossary row](GLOSSARY.md#ports-and-ends).                                                                                 |
| end                   | One of the two attachment points of an edge: `from` or `to`. See the [glossary row](GLOSSARY.md#ports-and-ends).                                                                                    |
| event simulation      | A simulation with a clock that checks the solver on a small design. It is a test instrument, and it is not a part of the product. Do not shorten it to simulation.                                  |
| fan-out               | The number of calls to the next node that one request causes. See the [glossary row](GLOSSARY.md#traffic-and-load).                                                                                 |
| filler design         | The design file that uses each component, rule and edge setting that the other audit systems do not use.                                                                                            |
| finding               | The result that a rule reports on a node or an edge. Not an observation of an audit. See the [glossary row](GLOSSARY.md#the-solve).                                                                 |
| fix preview           | The dialog that shows what the fix of a rule changes, and the figures that it moves, before the user applies it. See the [glossary row](GLOSSARY.md#surfaces).                                      |
| floating              | The draw.io word for an end that the board places again after each change, with nothing stored. Adjective only.                                                                                     |
| frame time            | The time between two images that the canvas draws. See the [glossary row](GLOSSARY.md#units-and-kinds).                                                                                             |
| journey               | One goal of one persona, from the first action to the result, written as a sequence of stories.                                                                                                     |
| legend                | The panel behind the help button of the board. It explains the status colours and lists some shortcuts. See the [glossary row](GLOSSARY.md#surfaces).                                               |
| managed service       | A service that a provider runs, for example S3 or SNS. The user does not choose its machines.                                                                                                       |
| mesh sidecar          | The component `net.sidecar`: a proxy that runs beside one service. Not the sidecar of a design file.                                                                                                |
| near miss             | A design one setting away from a design where a rule fires. The rule must stay silent on it.                                                                                                        |
| objective             | A limit that a scenario grades a design against: a p99, an error rate, an availability or a monthly cost. `JOURNEYS.md` calls it a target. See the [glossary row](GLOSSARY.md#rules-and-scenarios). |
| observation           | One thing that an audit saw in the product and recorded, with its reproduction. Not a finding.                                                                                                      |
| operator              | The persona who owns a running system and has measured figures for it.                                                                                                                              |
| palette               | The list of components that opens over the board. The user finds a component by its name and places it from the list. See the [glossary row](GLOSSARY.md#surfaces).                                 |
| partition             | One part of an event stream that one consumer reads in order. The key-value store uses the word for a shard. See the [glossary row](GLOSSARY.md#data).                                              |
| persona               | One of the three kinds of user that `JOURNEYS.md` describes.                                                                                                                                        |
| pin                   | A port that the user chose for an end. Noun only.                                                                                                                                                   |
| prefix                | The first part of an object key in an object store. S3 sets its request limit for each prefix.                                                                                                      |
| probe                 | A script that solves one design with one change and prints what changed. It asserts nothing.                                                                                                        |
| product owner         | The person who decides what the product does. Not "the user".                                                                                                                                       |
| provenance            | The record that says what a figure rests on: measured, derived or assumed. See the [glossary row](GLOSSARY.md#the-document).                                                                        |
| pull request          | A proposed change to a branch, for review. GitLab calls it a merge request.                                                                                                                         |
| quota                 | A limit that a provider sets on an account. More replicas do not raise it.                                                                                                                          |
| re-point              | The gesture that drops the held end of an existing edge in a new place. Noun and verb.                                                                                                              |
| reader                | A program that parses a design file, as `FORMAT.md` defines it. Not the person at the board.                                                                                                        |
| registry              | The components, rules and scenarios that the kzkt package ships as YAML files.                                                                                                                      |
| request class         | One kind of request in a workload, with its own share of the traffic or its own fixed rate. `MODEL.md` calls it a segment. See the [glossary row](GLOSSARY.md#traffic-and-load).                    |
| reviewer              | The persona who approves or rejects a change to a design in a pull request.                                                                                                                         |
| route                 | The record that says how an edge is drawn: its two ends and its bends. See the [glossary row](GLOSSARY.md#the-path-of-an-edge).                                                                     |
| rung                  | One traffic factor on the ladder that the headroom solves: 1, 1.5, 2, 3, 4, 6, 8, 12 and 16.                                                                                                        |
| sidecar               | A part of the design file that the solver does not read: `layout` and `routes`.                                                                                                                     |
| splice                | The gesture that puts a new card on an existing edge and makes two edges of it. Noun and verb.                                                                                                      |
| story                 | One thing that a user must be able to do, with the conditions that show it is done.                                                                                                                 |
| stress design         | A generated design that tests one scale limit of the app.                                                                                                                                           |
| stub                  | The straight part of an edge between a port and its first corner. See the [glossary row](GLOSSARY.md#ports-and-ends).                                                                               |
| subscriber            | A service that gets each message that a pub/sub topic publishes.                                                                                                                                    |
| thread pool           | The fixed number of threads that a server uses to run requests at the same time.                                                                                                                    |
| traffic factor        | The number that scales every request class that has a share. At 3×, those request classes send three times the requests. See the [glossary row](GLOSSARY.md#traffic-and-load).                      |
| trust zone            | A group with the `trust-zone` tag. It marks a network boundary or a security boundary. See the [glossary row](GLOSSARY.md#rules-and-scenarios).                                                     |
| undo                  | The command that reverts the last edit. Noun only.                                                                                                                                                  |
| user                  | A person who uses the board. Not a program, and not one named person.                                                                                                                               |
| waypoint              | One point in `waypoints`. The drawn edge goes through it. See the [glossary row](GLOSSARY.md#the-path-of-an-edge).                                                                                  |
| yours                 | An end whose port the user chose. The board does not choose it again.                                                                                                                               |

**How to add a row.** Give the term, then one sentence that says what it means. If you
cannot write that sentence, the term is not ready to use. If two terms would need the
same sentence, keep one. Put the other in the table "Words to avoid in prose" of
`docs/reference/GLOSSARY.md`, with the columns `Use` and `Do not use`.

## Extra rules

These rules are not part of ASD-STE100. They cover engineering documentation in this project.

| ID   | Rule                                                                                    |
| ---- | --------------------------------------------------------------------------------------- |
| KZ-1 | Keep the conjunction "that". It marks where the clause starts.                          |
| KZ-2 | Do not hide a relation behind "with". Name the relation.                                |
| KZ-3 | If a pronoun can point at more than one noun, repeat the noun.                          |
| KZ-4 | "This" at the start of a sentence must point at a noun, not at the sentence before it.  |
| KZ-5 | Do not use Latin abbreviations. Write "for example", not "e.g."                         |
| KZ-6 | Use gender-neutral language. Address the reader as "you".                               |
| KZ-7 | Do not use a double negative. State the positive condition.                             |
| KZ-8 | Give a measurement with its unit and its method. A number with no method is an opinion. |

The checker reports Latin abbreviations (W011), double negatives (W015) and hedges (W016)
under the standard's rule 1.1. It does not test KZ-1 to KZ-4, KZ-6 or KZ-8.

## Headings

These rules extend `references/headings.md` in the skill.

**Word cap.** A heading holds **ten words** at most. STE rule 8.7 counts a heading as one
word, so no sentence limit applies, and this cap takes its place.

**Structural labels.** A closed set. Use these words exactly. Do not invent a synonym.

| Label          | Contents                                               |
| -------------- | ------------------------------------------------------ |
| `Status`       | Where this work stands now                             |
| `Why now`      | What made this the next thing to do                    |
| `Steps`        | The work, in order                                     |
| `Done when`    | The conditions that close it                           |
| `What shipped` | What exists at the end that did not exist at the start |
| `Still open`   | What this work did not settle                          |
| `What is left` | The same, when the work continues                      |

**The count form.** `<count> <things>, <how they were found>` is the strongest content heading
this project uses. It works because the count is a claim a reader can check. These three are
real headings, quoted exactly:

- Six defects the tests could not see
- Three rules deleted, each on a measurement
- Three versions in one day, and what the machinery cost

**Examples from this project.**

| Do not write                                           | Why                               | Write                                                         |
| ------------------------------------------------------ | --------------------------------- | ------------------------------------------------------------- |
| The shape                                              | generic noun; it fit 17 documents | The module layout: one file per git noun                      |
| The brief                                              | generic noun                      | The brief: three registry fields that were readable nowhere   |
| Placement mode                                         | no predicate                      | Placement mode: nothing is written until the click            |
| The constraint, because it shaped every other decision | no subject                        | The listbox constraint: no focusable element inside an option |
| What each gap actually was                             | "gap" is not yet defined          | The three gaps: a free hop, a fixed bill, an overstated p50   |
