# The documents

A map of the documents in this repository, by folder. Each folder holds one kind of document.

## Read these first

Three pages tell you what the figures are worth, and how the project made them.

1. [The error table](reference/MODEL.md#92-the-error-table), in `MODEL.md`. It gives the
   difference between each figure on the board and an event simulation of the same design.
2. [`how-it-was-built.md`](how-it-was-built.md). It tells how the project built KZKT with AI
   coding sessions, and what stopped a bad change.
3. [ADR-006](adr/006-the-sizing-claim-is-conditional.md). It records when a figure can size a
   system: the claim is for each figure, and it rests on the inputs that the figure uses.

## `reference/`

What is true now. When the code and a reference document disagree, one of them has a defect.

| File                                             | Subject                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| [`MODEL.md`](reference/MODEL.md)                 | What the solver models and why, its known defects, and its measured error |
| [`FORMAT.md`](reference/FORMAT.md)               | The design file format, normatively. It is public API                     |
| [`SCHEMA.md`](reference/SCHEMA.md)               | How the schema works, and why                                             |
| [`GLOSSARY.md`](reference/GLOSSARY.md)           | One name for each thing, in the code, on the screen and in the docs       |
| [`STE-TERMS.md`](reference/STE-TERMS.md)         | The project terms of the controlled English that the docs use             |
| [`strategic-ddd.md`](reference/strategic-ddd.md) | The bounded contexts, the subdomains and the context map                  |
| [`UI.md`](reference/UI.md)                       | The visual language, and what the board does when a user places things    |
| [`JOURNEYS.md`](reference/JOURNEYS.md)           | What each persona must be able to do, and where the app differs today     |
| [`pixi-notes.md`](reference/pixi-notes.md)       | Traps in Pixi v8 that cost time here and are in no documentation          |
| [`DOCS.md`](reference/DOCS.md)                   | How a document here is written: its header, its status and its words      |

## `adr/`

One decision for each file, with the options that lost and why. [`adr/README.md`](adr/README.md) is
the index. A decision that changes gets a new record that supersedes the old one, and the old one
stays as it was.

## `roadmaps/`: an archive

A record here is true on its dates. What is true now is in `reference/`. One record for each
phase: what shipped, what the project decided, and what the build found.
[`roadmaps/interludes.md`](roadmaps/interludes.md) holds the work between the phases. The plan
and the status of each phase are in [`ROADMAP.md`](../ROADMAP.md).

## `evidence/`: an archive

A note here is true on its date. What is true now is in `reference/`. The measurements, and the
ones that changed a plan. A note here is not a decision.
[`evidence/README.md`](evidence/README.md) indexes the notes and says what came of each.
[`evidence/testbeds/`](evidence/testbeds/) holds the scripts and the designs that made the
measurements, so that each one can run again.

## `case-study/`

One worked example: a shop sized for its Black Friday peak. [`case-study/black-friday.md`](case-study/black-friday.md)
is the article, and the design file that it uses is beside it.

## `how-it-was-built.md`

How KZKT was built with AI coding sessions. It says how the project organised the work, what
stopped a bad change, and what the project had to learn.

## `media/`

The pictures that the README and the case study show.

## Outside `docs/`

| File                                                          | Subject                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------- |
| [`README.md`](../README.md)                                   | What KZKT is, and how to run it                                       |
| [`CONTRIBUTING.md`](../CONTRIBUTING.md)                       | How to set up, test and propose a change                              |
| [`SECURITY.md`](../SECURITY.md)                               | How to report a problem, and the parts of the server that matter most |
| [`code-style.md`](../code-style.md)                           | The conventions for TypeScript, React and Next. They are binding      |
| [`CLAUDE.md`](../CLAUDE.md)                                   | The invariants, and the instructions for an AI coding session         |
| [`ROADMAP.md`](../ROADMAP.md)                                 | The phases, their order and their status                              |
| [`packages/kzkt/README.md`](../packages/kzkt/README.md)       | The engine and its command line                                       |
| [`packages/kzkt/CHANGELOG.md`](../packages/kzkt/CHANGELOG.md) | What each version of the engine changes                               |
