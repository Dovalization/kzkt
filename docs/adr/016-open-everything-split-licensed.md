---
status: superseded
superseded_by: "ADR-041"
date: 2026-08-19
deciders:
  - Guilherme Doval
related:
  - Phase 22
  - Phase 23
tags:
  - strategy
  - licence
---

# ADR-016: Open everything, split-licensed

## Context

Open-sourcing had been carried as an open question for months, and the reasons for it kept
weakening.

It is not an acquisition lever. Most users never look at the repository, and it lets
another project read the simulation model while you cannot read theirs. ADR-015 then dropped
both product reasons, registry as moat and schema as standard, which left credibility and
portfolio value alone.

The git-native arc supplied the product reason the question had been missing.

## Decision

Open everything, split by licence.

| Licence    | Covers                                           |
| ---------- | ------------------------------------------------ |
| Apache-2.0 | the engine, the CLI, the schema and the registry |
| AGPL-3.0   | the app                                          |

Which licence covers a file follows from where the file sits. Everything under
`packages/kzkt/` is Apache-2.0 and everything else is AGPL-3.0.

## Consequences

- **The CI gate is the reason.** `kzkt check` runs in the user's own CI, and IaC culture
  reads what gates its builds. A closed binary in that position is a thing teams refuse.
- **The permissive half is the half that has to be adopted.** An engine somebody runs in
  their pipeline needs a licence their legal team does not have to think about. The app has
  no such requirement.
- **The split is enforced rather than documented.** The app depends on the package. Nothing
  goes the other way, and an ESLint fence proves it.
- **Another project can read the model.** That cost was known and is accepted, because the
  gate cannot do its job from behind a closed licence.

## Alternatives considered

| Option                                    | Why it lost                                                                               |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| Stay closed                               | A closed binary in somebody's CI is a thing teams refuse                                  |
| One permissive licence for everything     | Gives the app away for the sake of the engine, which is the half that needs it            |
| One copyleft licence for everything       | AGPL on a CLI in somebody's pipeline is the licence their legal team blocks               |
| Open the engine, keep the registry closed | The registry is what the gate acts on, and a gate you cannot read is one you cannot trust |
