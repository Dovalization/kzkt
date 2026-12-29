---
status: proposed
date: 2026-12-27
deciders:
  - Guilherme Doval
related:
  - ADR-033
  - ADR-056
tags:
  - product
  - rules
  - ui
---

# ADR-059: The app reads the rules that a project switches off

## Context

A project can switch a rule off in `kzkt.config.yaml`, under `ignore`. Only the command line read
the file. So the build passed, and the board showed the same issue at each open.

ADR-033 refused a list of dismissed issues that stays, because somebody dismisses an issue once and
never sees a real one again. That is still true of a button whose list stays in one browser. A line
in a file of the repository is different. A reviewer reads it, and it has a history, whether a
person writes it or a button does.

## Decision

The app reads `kzkt.config.yaml` at the root of the design's working copy. An issue of a rule in its
`ignore` list is in no count and on no mark. It stands in a closed group, "Ignored (n)", at the end
of the Issues panel. The status of a node does not change, because it is a figure of the solve.

A design can name its own rules under `ignore`, for the whole design or at one node or one edge
(FORMAT §5.11). The command line and the board read it, and the board writes it: each issue has one
control, on its line and at the top of its card, that opens a menu to ignore it for one node or one
call, or for the whole design. The closed group takes an entry back with one press. The app writes
no config file. This changes ADR-033 in one part. A list of issues that a project set aside can
stay, where the list is a file of the project.

## Consequences

- The board and the gate agree on what the project set aside.
- A node can say "Failing" where the cause is in the closed group. The panel of its badge still
  names the cause, and marks it "(ignored)".
- A sharper rule that is switched off still takes the place of the general one where it stands, as
  in the command line. Else the board would show an issue that the gate does not have.
- It covers no other place, in the config file or in a design: an ignored call does not take the
  issue of the node that it calls with it, so that nothing is hidden without a trace. So a project
  that switches a sharper rule off can see an issue on a node, and its build can fail for it.
- An entry at a call is about one connection. A call that moves to another node loses it, and Undo
  brings it back.
- The four issues of the solver that cannot be switched off stay on.
- A scenario has no button and reads no list of its design, because what it grades is what a learner
  would else switch off.
- A file that the app cannot take switches off nothing. The panel gives the reason.
- A project that runs `kzkt` in a sub-folder has a config that the app does not see.

## Alternatives considered

| Option                                                | Why it lost                                                            |
| ----------------------------------------------------- | ---------------------------------------------------------------------- |
| A button that sets an issue aside in one browser only | It is the dismissible list of ADR-033, with no reviewer and no history |
| Leave the issues out, with no group                   | Nobody sees what the project set aside, or how to get it back          |
| Keep the marks and dim them                           | A mark that stays is the noise that the project asked to stop          |
| A dialog for a file with an error                     | The board works without the file, so nothing must be answered          |

## Implementation notes

`packages/kzkt/src/cli/config.ts` reads the text for the command line and for the app. The findings
provider splits the list once, after the rules ran, so each surface reads the same split.
