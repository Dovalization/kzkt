# Phase 51 — an edge that stays where you put it

**Status:** closed 2026-09-08. Nine commits.

The board could aim an edge and then quietly un-aim it. This phase makes an edge's shape
survive the next thing that happens on the board, and inverts the default that made it not.

## Why now

`docs/evidence/scope-edge-placement.md` audited what the router does and found the complaint was
not that the routes are ugly. It is that they do not HOLD. Draw an edge where you want it,
add a node three columns away, and the line has moved — because every end was re-picked from
scratch on every solve, and a side you chose was indistinguishable from a side the router
guessed.

## 1. What shipped

| Commit    | Subject                                                                        |
| --------- | ------------------------------------------------------------------------------ |
| `f4aa8ab` | an edge somebody bent keeps the plain stub, so a neighbour cannot eat the bend |
| `78ff3c0` | a bend aimed off a top or bottom port is drawn, not trimmed                    |
| `38203e9` | a starter can carry routes, and the checkout starter aims one                  |
| `f435744` | a stub is never a handle, and a straight run is one segment                    |
| `c4b6fee` | an aimed edge is an occupant, so a grown card cannot land on it                |
| `b5ad5d0` | an edge is born fixed, and a selected edge says which ends are                 |
| `fbdd4ee` | the edge panel says who shaped the line                                        |
| `32aee26` | the release decides the pin, and only for the end it lands on                  |
| `bfbb7a3` | one word for it, and the docs catch up with the inverted default               |

## 2. The inversion: an edge is born FIXED

The default was that every end floats — the router re-picks it whenever anything moves — and
a drag pinned one end. Reversed: an edge is born with both ends fixed to the sides it was
drawn on, and the router only re-picks what the reader has explicitly released.

The vocabulary is draw.io's pair, **fixed and floating**, and it was three words before that
— "pinned", "aimed", "witness" — each tried and each dropped. Borrowing the pair means the
audience has read it before.

**What a fixed side does NOT do is freeze the path.** A fixed END is held to a side; the
slot along that side, the stub, and the corridor stay the router's. Only a bend (`via`)
states the path. That distinction is what lets an edge keep the side you gave it while still
routing around a card that moved into the way.

## 3. The mark, and the two ways it was got wrong

E13 asks for a fixed end to look different from an automatic one. It took four attempts and
one recorded reversal.

**A 2px tick in the card's own outline colour was drawn, read as absent, and written up as
"the board is bare, the mark is empty."** That conclusion reached two canonical documents
before a human said "I don't see much difference, what changed?" Re-run with a 14px magenta
probe, the answer inverted: 1 edge in 7 on a hand-drawn board is aimed. `f3ccdf7` reverses
`67569db`, and both are left on the record.

The lesson generalises and this project has now paid for it twice: **a mark quiet enough to
pass E13's own "quiet" is also quiet enough to be misread as absent.** It is the same shape
as the arrowhead that hid a backwards animation for 698 commits.

**The measurement changed answer when the board changed.** Measured on the authored corpus a
fixed side is rare; measured on a board a person actually drew, "every board a person draws
has one on nearly every edge." `testbeds/hand-built-board.yaml` exists so that measurement
is repeatable.

**Item 3 was answered narrower than asked**: the mark shows on SELECTED edges only, which is
draw.io's own model. A board-wide mark on every fixed end, once every edge is born fixed, is
a mark on everything — and a mark on everything marks nothing.

## 4. Item 1's third candidate

"The bend that vanishes when a neighbour joins the side" had two obvious repairs and neither
satisfied E10. Measuring waypoints from the anchor is one line and breaks no test — both
existing fixtures put their waypoints behind the anchor rather than merely inside the stub,
which is exactly why the defect was invisible — but it reintroduces a small reversal.
Clamping changes `keptWaypoints`' index contract, which two modules depend on.

The third candidate is one line and satisfies E10: **an edge carrying `via` does not take a
growing standoff.** The module already partitions on that predicate — "what cannot move is
placed first". The nesting exists for edges the router shapes; a bent edge's shape is already
decided.

## 5. What the inversion created, and nobody would have looked for

Making every edge born fixed means every edge has a side nobody chose deliberately, and
nothing ever released it. So a card could be dragged across the board and its edges would
keep entering from the side they used at the old position — the "stale sides" defect,
`testbeds/stale-sides.ts`.

The repair was found by elimination and measured. Provenance (tracking which sides a human
touched) is floating by another name. Releasing reversed sides recovers 78% of the length for
75% of the flips. **Releasing the moved card's own ends** matches or beats floating with zero
flips on untouched cards, and is what shipped (`dd22b25`).

## What this phase found

**The routing preference's copy had gone false in both halves.** "Automatic re-routes
everything… Manual leaves any edge you have touched alone" — the inversion killed both
claims, and the control went on describing behaviour it no longer had until `26f6f08`.

**A vocabulary sweep by regex misses camelCase.** `pinnedRuns` survived the rename to
fixed/floating because the pattern wanted a word boundary and a camelCase compound has none.
