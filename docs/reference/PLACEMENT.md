# Placement — what the board should do when you place things

_Written 2026-09-07, before the repairs in `docs/evidence/scope-edge-placement.md`._

**Scope: layout only.** Where a card sits, which face a line leaves by, where it bends,
what moves when you move something. Nothing here is about the simulation — not a number,
not a status, not a finding. A story that needs the solver to be right is in the wrong
file.

**The user these are written for** runs the system they are drawing. They arrive with a
picture already in their head and are trying to get it onto the board; they are not
exploring, and they are not being taught. The board's job is to hold the picture with as
little argument as possible.

Stories are numbered so a commit can name one. Where today's board does not do what a
story says, §9 says so — the stories are the intent, not a description.

## 1. The five principles the stories share

- **P1 — The board changes what I changed.** After an edit, anything that moved that I did
  not touch is a thing I have to explain to myself. One or two is a puzzle. Every time is
  a board I stop trusting.
- **P2 — The board chooses once, and then it is a promise.** If I put an end somewhere on
  purpose, it stays there until I move it. If I did not, the board chooses for me — and
  then holds that choice, rather than re-deciding it every time something near it moves.

  _(Rewritten 2026-09-08, and the old wording is the interesting half: "an absence is not
  a promise… the board must go on choosing as the layout changes, rather than freezing the
  first guess." Measured, going on choosing is what makes a board change what you did not
  change — 16 side flips on a hand-built board against zero when every end is fixed. That
  is P1's complaint exactly, so the tension below is now settled in P1's favour.
  `docs/evidence/scope-board-ux.md` §4.)_

- **P3 — Nothing invisible decides behaviour.** If two edges respond differently to the
  same edit, I can see which is which without clicking either.
- **P4 — Every automatic choice can be overridden, and every override can be undone**, both
  in one gesture, both findable without being told.
- **P5 — Continuous in, continuous out.** Moving a card a little changes the drawing a
  little. A gesture that crosses no boundary I can see should not produce a jump I cannot
  miss.

P1 and P2 were in tension on purpose, and the tension WAS the subject: P2 said a thing I
fixed must not move, P1 said the board must not surprise me, and they were reconciled by
making the fixed side VISIBLE (P3) — an end that stays put is only a surprise while I
cannot tell it is held.

**The tension is mostly gone, because the second clause of P2 was the half causing it.** A
board that re-chose its sides surprised P1 every time a neighbour moved; a board that
chooses once surprises nobody, and there is no longer a mixture of two kinds of edge
behaving oppositely for P3 to have to disambiguate. What P3 still has to answer is
narrower and it is about the PATH, not the sides: a bend somebody placed is kept where a
generated corridor is not, and only one of those is a promise. The edge panel's `route`
row says which, and the end handles say which sides were chosen deliberately.

## 2. Placing a node

**N1. As someone building a board, I drop a component where I want it, and it stays
where I dropped it.**

- It lands on the grid, at the position under the pointer, without being nudged into a
  slot the board preferred.
- No other card moves.
- Undo removes it and nothing else.

**N2. I grow the next node straight out of the one I am on, without fixing twice.**

- Pulling from a port and letting go on empty board asks what to put there, and puts it
  where I let go.
- Clicking a port — no drag — puts it a sensible distance out on that side, because I have
  already said which side by clicking that dot.
- It lands where an arrange would have put it, so a board built entirely of clicks is
  already in the shape an arrange would produce rather than one it would immediately move.
- **Settled 2026-09-08 by measurement: the grow paths keep their fixed side**, and that is the
  stated exception. Dropping it was the other option and the numbers refuse it — `facing`
  answers left or right whenever two cards are a card's width apart horizontally, whatever
  the vertical gap, so a node grown by pulling from a TOP or BOTTOM port would leave by
  another side on 80% of the places a hand could drop it. That is not "usually". A left or
  right pull loses 17%, all of it directly above or below the source. The CLICK path needs no
  exception: `landingSpot` places on the side clicked and `facing` reads all four back
  unchanged. `scope-board-ux.md` §4, `testbeds/pull-versus-facing.ts`.
- The exception is narrow, and it was already written that way. The pull is an instruction
  only while the drop AGREES with it: pull right, drop left, and the drop wins — which is
  this story's own first bullet, "puts it where I let go".
- Either way the new node arrives connected, and the edge leaves by the side I pulled from.

**N3. I drop a component onto an existing line and it splices in.**

- `A → B` becomes `A → N → B`, in one undo.
- The line keeps flowing the way it did: the node is entered from the side the line
  arrived by and left from the side it was heading.
- Neither `A` nor `B` moves.
- `A`'s end and `B`'s end keep what they had. A pin on either card stays on the hop that
  still touches that card. The bend on `A → B` does not survive. Its corridor ended at `B`,
  and the near hop now ends at `N`. _(2026-09-10, ADR-039. P6 in `scope-edge-model.md`.)_

**N4. Cards do not overlap. The board prevents it and does not tidy afterwards.**

- While I am carrying a card — one I picked up off the board, or one I am placing from the
  palette — it draws as a ghost, above everything, so I can see both where it is going and
  what is underneath it.
- Over free space the ghost reads as placeable; over an occupied spot it reads as not,
  before I let go rather than after.
- Letting go on an occupied spot does not place the card **and does not end the gesture**. I
  am still carrying it. The board says, in a sentence, why it refused, and I carry on and
  put the card down where there is room.
- Nothing else moves to make space. The board never rearranges the cards I did not touch in
  order to accept a drop (P1).
- **The test is a minimum CLEARANCE, measured on what is DRAWN.** A card is 192 × 120 and a
  node occupies more than that — the marks below it, and the icon cresting its top edge once
  the face redesign lands (`docs/reference/UI.md` §2). Two nodes may not overlap and may not come
  closer than **half a grid step, 12 units**, drawn extent to drawn extent. Touching is as
  bad as overlapping: a board where two cards are one unit apart reads as a mistake.
- **12 is what the board already produces** _(decided 2026-09-07)_. `layeredLayout` reserves
  24 between drawn extents, and `movesTo` then snaps the positions, which pulls the row pitch
  from 199 to 192 and the clearance to 17 — at every rung on the ladder. 17 clears 12 and
  fails 24. So the rule codifies the clearance that is on screen rather than the one the
  layout intends, and every board an arrange has ever produced passes it unchanged.
  _Overtaken the same day (`109a389`): the layout snaps its own output now, so an arranged
  board clears 41 at steps 24 and 48 and 89 at 96. The rule stays at 12 — it is the floor,
  and what the layout leaves is a look._
- The alternative was 24, the number the layout reserves on purpose. It is the better number
  and it costs the layout its independence from the snap step: separations would have to
  quantise upward, so the same design arranged at step 24 and at step 96 would get rows 216
  and 288 apart, and every imported design would visibly move. Declined for that.
  _The quantisation was built anyway at 48.5, for a different reason — at the 144-tall card
  the unsnapped pitch was landing rows −7 apart — and rows do sit 240 apart at 24 and 288 at 96. What was declined stays declined: the margin is not 24._
- Escape puts the card back where it came from and writes nothing.
- The move is written when the card LANDS, so undo takes back one placement rather than the
  path I dragged along.

**N4d. A splice makes room, and it is the one gesture that may.**

- Fitting a third card between two arranged ones needs 223 units of vertical room where an
  arranged board has 24, so a splice cannot obey N4 by finding a gap: there is never one.
- So the two cards the line joins move apart far enough for the new one to sit between them,
  and they stay moved.
- **This is a named exception to P1 and the only one** _(decided 2026-09-07)_. It is
  defensible because I acted on the relationship between exactly those two cards — I dropped
  a component on the line joining them — so they are not cards I did not touch. Every other
  gesture still moves only what I moved.
- The alternative was landing the node beside the line instead of between the cards, which
  keeps P1 whole and gives me a shape I did not ask for; or exempting the splice from the
  clearance rule, which makes the one gesture most likely to crowd a board the one gesture
  that may.

**N4a. A carried selection behaves as one card.**

- If any card in it would land on something, the drop is refused for all of them, together,
  with the same explanation.
- The selection keeps its shape exactly: the cards in it do not move relative to each other,
  at any snap step.

**N4b. A refusal explains itself where it happened.**

- I do not go looking for the reason and I do not have to dismiss it. It appears at the
  refusal, says what is in the way, and goes on its own.
- It never takes focus and never interrupts the gesture — I am still holding the card while
  I read it.

**N4c. A design that ARRIVES overlapping still opens, and I can still work on it.**

- A file, an import, or a design last edited by something else draws exactly as it is. The
  rule governs what a gesture may do, never what a document may contain — invariant 6, and
  the board must never refuse to draw a design it was handed.
- **The rule judges what my drag CHANGED, not the whole board.** A drop is refused when it
  creates a violation that was not there; a pair that was already too close can still be
  moved, including to somewhere still too close, as long as I am not making some other pair
  worse. Otherwise the two cards of an existing overlap would be frozen — every position I
  tried would still have them too close, and the rule would strand the design instead of
  helping me fix it.
- Cleaning one up is an arrange, which I ask for.

## 3. Moving nodes

**N5. When I drag a card, the lines follow it and nothing else on the board moves.**

- Edges attached to the card are redrawn. Edges attached to two cards I did not touch keep
  the shape they had.
- This is the story P1 exists for, and it is the one most worth holding: the cost of
  breaking it is that I stop being able to predict any edit.

**N6. When I drag a card slowly, the lines move slowly with it.**

- A one-step drag changes the drawing by about one step. No line switches to a different
  face of a card between two frames unless the cards genuinely changed their relationship
  — one passing above another, or clear of it.
- When a face does change, it changes once and stays changed. Dragging back and forth
  across the same spot does not flicker.

**N7. When I nudge a card with the keyboard, it behaves exactly as dragging it does.**

- Same grid, same effect on the lines, same undo granularity.

**N8. Moving a card re-attaches its OWN edges, and touches nobody else's.**

- The board chooses again for its own ends on the card I moved, and it writes the new
  sides down. Those sides then hold when the other card moves (E2). A pin on that card stays
  where I put it. I chose that port, and the board did not.
- The far end of each of those edges keeps its side and its port. That card did not move.
- A bend I placed stays where it is (E9). When both cards move together by the same amount,
  the bend moves with them. When they move by different amounts, it stays where it is.
- Align, distribute and the room a splice makes move cards the same way. _(2026-09-10, F9 in
  the Phase 52 record. Before, they skipped this rule.)_

_(Restated 2026-09-10, ADR-039. The story said "the ends on the card I moved go back to
automatic" and "a bend goes with them". That was correct while every end was the board's.
The story became wrong when a dot could name a port. A drag then removed the one thing on the board
that the user did on purpose.)_

_(Reversed 2026-09-08. It read "a side I fixed survives the move (P2)", which was right
while a fixed side meant somebody had chosen it. E2's inversion made fixed the default,
so nothing aged one out: after a dozen card moves, half of every end on five of six boards
was held to a side the cards had left, and the lines went the long way round to reach it —
70% more line drawn. Three repairs were measured. Releasing every REVERSED side recovers the
length by giving back three quarters of the flips, which is floating with extra steps.
Releasing the moved card's own ends matches or beats a fully floating board on five of six
starters and cannot flip an edge on a card nobody touched, because it never looks at one.
`docs/evidence/testbeds/stale-sides.ts`)_

**N9. When I arrange a selection, I get a clean layout and no leftovers.**

- The board lays out the nodes again. For each edge between them, it chooses the sides for the
  new layout and writes them down. My pins and bends on those edges go, because they were about
  the layout that the arrange replaced. _(2026-09-10, F8. Before, the arrange removed the route,
  and the edge then floated.)_
- An edge with one end outside the selection keeps that end, port and all. The board chooses
  the side on the end that moved, and the bend goes. No end keeps a side that the old layout chose.
- If the new layout puts a card on a card outside the selection, the board moves the whole
  block to the nearest clear place. No card outside the selection moves. If no clear place is
  near, the arrange does nothing and says why. _(2026-09-10, F5 in the Phase 52 record.)_

## 4. Drawing an edge

**E1. I pull a line from a card and drop it on another, and I get the connection I drew.**

- While I hold it, the line shows me exactly what I will get: the path it will take and
  the point it will attach to — not an approximation, and not a straight line to my
  cursor.
- Letting go leaves the line where the preview had it.

**E2. Dropping on a card's FACE means "connect these two, you choose where — once".**

- That end is the board's. The board chooses the side and the port from the position of the
  other card, and writes the side down. It chooses again when the card under that end moves
  (N8). It does not choose again when the other card moves, or when a neighbour arrives.
  _(Restated 2026-09-10, ADR-039.)_
- _(Reversed 2026-09-08. It used to mean the board went on choosing for ever. Measured on
  the one hand-built board here, all-floating flips a side 16 times over a full sweep and
  all-fixed flips none, while the worst card cutting during a drag goes DOWN. draw.io is
  the precedent: a connection dropped on a shape's connection point is fixed, and most end
  up fixed. `docs/evidence/scope-board-ux.md` §4)_

**E3. Dropping on a specific DOT means "connect them HERE, not wherever you would have".**

- That end is yours. It attaches at that dot and stays there through every edit: a card
  move, an arrange outside it, or a new neighbour. It stays until I grab that end again.
  The board never chooses a pin again. _(2026-09-10, ADR-039. Before, a move of its own card
  released it.)_
- The pin beats the port that the board prefers for that end. A pin is the one thing on
  the board that a move does not change. A neighbour cannot take it (P1 in `scope-edge-model.md`).
- The other end is untouched: dropping precisely at one end is not a statement about the
  other.
- The dot is a big enough target that I hit the one I am looking at, at the zoom I am
  working at.

**E4. Dropping on empty board asks me what to put there.**

- The line stays drawn while I choose, so I can see what I am answering.
- Cancelling leaves the board exactly as it was — no node, no edge, no route.

**E5. Drawing a new edge does not rearrange the edges that were already there.**

- Adding a line to a busy side may make room for it. It may not move other lines to
  attachment points I would not have chosen, and it may not change the shape of a line
  between two cards I did not touch.
- This is the sharpest instance of P1, because I am looking at the line I just drew and
  not at the ones behind it.
- One thing it can do, and does. When the new edge sorts before an edge already on that
  side, the stub of the old edge grows by one lane. Its first corner then moves by 12 units.
  The port holds still. The corner does not. The corner move is the price of the stub
  nesting. Without the nesting, a fan of edges reads as a comb. The corner move is the one
  item in `scope-edge-model.md` §2 that stays as it is. _(Stated 2026-09-10. P7.)_

**E6. I can connect two cards more than once, and tell the two lines apart.**

- Two edges between the same pair are drawn as two, on distinct attachment points, without
  overlapping for any part of their length.

## 5. Re-pointing an end

**E7. I pick up an end and put it somewhere else, and only that end moves.**

- The other end stays exactly where it is, on the side it was on.
- A drop on a dot makes that end mine (E3). A drop on a face gives it to the board (E2). The
  board then chooses for the card it landed on. No choice made for the old card survives.
- The other end stays where it is in the preview and after the release. The board does not
  compute its port again while the far end is in the air. _(2026-09-10. P10.)_
- Dropping it back where it came from changes nothing at all — an abandoned gesture writes
  nothing.

**E8. An end in the air behaves the same whether the edge is new or already exists.**

- Same dots offered, same preview, same rule about what a drop means. I should not have to
  know which gesture I am in.

## 6. Shaping a line

**E9. I push a stretch of line out of the way, and it stays where I put it.**

- The segment moves along its own axis; the corners either side follow.
- The rest of the line is unchanged.
- The shape survives everything, and that includes a move of the two cards. When I move one
  card, the bend stays where it is and the line still goes through it. When I move both
  cards together, the bend moves with them. Three actions remove it. I straighten the line
  from its menu, I arrange a selection that includes it, or I splice a card onto it (N3). _(Reversed 2026-09-10, ADR-039. The
  story said "survives everything except the two cards moving", which was the Phase 45 rule.
  A bend that disappears on a move is the surprise that the model must remove. draw.io keeps
  its bends too.)_

**E10. A bend I placed is not affected by anything else on the board.**

- Not by another edge being drawn, not by an edge on the same side, not by a node
  somewhere else being moved. My bend is where I left it. A card move does not remove it
  (E9).

**E11. Every stretch of line long enough to grab, I can grab.**

- And a line too short to offer anything still offers one thing, so a selected edge is
  never a dead end.
- Unless there is no line: two cards close enough that the departing and arriving stubs
  meet have nothing between them, and `via` cannot move an anchor. The floor is one
  handle on the shortest real stretch, not a handle where there is no stretch — offering
  one there drew a spur, which is a dead end that also lies.

## 7. Getting back to automatic

**E12. I can hand any edge back to the board, whole, in one action.**

- Sides and bends together. After it, the edge behaves exactly like one I never touched.
- The board chooses both sides for where the cards are now, and writes them down, as it does
  for a new edge. My pins and the bend go. _(2026-09-10, F8 in the Phase 52 record. Before,
  the reset removed the route, and the edge then floated.)_

**E13. I can see which edges I have fixed and which I have not.**

- Without clicking them, without a menu, and without having to remember what I did five
  minutes ago (P3).
- The mark is quiet: this is a thing I look for when I want it, not something that
  decorates every board I open.
- The mark shows a pin: a square handle, where the board's end has a round one. The board's
  own ends have no mark. The mark is rare because pins are rare, not because it is faint.
  _(2026-09-10, ADR-039. Before, the mark showed a fixed side. After ADR-037 that was every
  end, so the mark showed everything.)_

**E14. Undo takes back exactly one thing I did.**

- A connection and the side it fixed are one action, not two.
- A move and the bend it invalidated are one action.
- Nothing I did not do appears in the timeline.

## 8. Crowding

**E15. A side that is carrying a lot of edges says so, and stays usable.**

- The attachment points stay far enough apart that I can see them as separate and hit the
  one I mean.
- When a side genuinely runs out of room, the board tells me by how it draws — it does not
  keep compressing until the dots merge into a smudge.

**The first clause is met and the second is untested, which are different things**
_(measured 2026-09-09, `testbeds/side-capacity.ts`)_. The card going to 192 at Phase 50 took
a side's span from 96 units to 144, so it now holds **7 edges at full pitch** where it held
5, compresses from 8, and does not let the dots touch until 11. Measured across every board we have — the five
starters as authored and auto-laid, and the hand-built board — **the busiest side anywhere
carries 4.**

So the dots are far enough apart everywhere, by a factor of two. The compression is still
silent, and nothing has ever reached it. That is the state to leave it in rather than build
a mark for a case no board produces: ADR-014's rule is that an escape hatch waits until the
corpus needs one, and this is the same argument about a warning.

**E16. Lines that run alongside each other are drawn as more than one line.**

- Two edges taking the same corridor are offset so both are readable, rather than one
  being drawn on top of the other.

**E17. A line does not cross a card when a route exists that does not.**

- And when no such route exists, it takes the least-damaging one rather than an absurd
  detour.

## 9. Where today's board disagrees

Measured in `docs/evidence/scope-edge-placement.md`, and in `scope-node-placement.md`
where the row says `node`; the section is in brackets.

| Story                               | Today                                                                                                                                                                              |     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| N2                                  | fixed 2026-12-08 (Phase 59, ADR-044). A pull, a double-click and "Add node" land the card where they point when there is room. When there is no room, the carry starts there (A31) | ✓   |
| E1–E3, E5, E7, E9, E10, E13, N3, N8 | built 2026-09-10 (Phase 52, ADR-039). The browser check and the work after it found nine more, and all nine are fixed. `docs/roadmaps/52-yours-or-the-boards.md` has each one      | ✓   |
| E2, E12, N9                         | fixed 2026-09-10. Reset route, arrange and a move write the board's sides, so an edge with no entry settles when one of its cards moves (F8)                                       | ✓   |
| N4, N9                              | fixed 2026-09-10. Arrange moves the laid-out block to the nearest clear place, or refuses and says why (F5)                                                                        | ✓   |
| N8                                  | fixed 2026-09-10. Align, distribute and the room a splice makes move cards through the move rule (F9)                                                                              | ✓   |
| E5                                  | fixed 2026-09-09 — a side has five ports that never move, and an edge takes the one nearest its midpoint; 2,466 straight-to-jogged → 4                                             | ✓   |
| E10                                 | the bend survives now (`f4aa8ab`); a 12-unit jog per neighbour remains where the slot moves and the corner does not [§2.4]                                                         | ~   |
| E9                                  | fixed 2026-09-07 (`78ff3c0`) — a bend off a top or bottom port was trimmed, never drawn [§2.4]                                                                                     | ✓   |
| E9, E11                             | fixed 2026-09-08 (`f435744`) — a stub is never a handle, and a straight run is one segment [board-ux §4]                                                                           | ✓   |
| E11                                 | narrowed with it: the floor stops where the two stubs MEET, and an edge that short now offers nothing [board-ux §4]                                                                | ~   |
| E10, N2                             | decided 2026-09-08 — a DECLARED route is an occupant, a generated one is not; costs 1.1% of grow spots [board-ux §4]                                                               | ~   |
| N6                                  | flips are one-way and legitimate; 0 of 112 reverse [§2.1] — the wobble is open                                                                                                     | ~   |
| E13                                 | fixed 2026-09-08 (`b5ad5d0`) — a selected edge's fixed ends are drawn differently from its floating ones                                                                           | ✓   |
| E2                                  | rewritten 2026-09-08 — the board chooses ONCE and then holds, and the edge default is fixed [board-ux §4]                                                                          | ✓   |
| N9                                  | fixed 2026-09-07 (`b607b49`) — the inside end gives up its fixed side, the outside keeps it                                                                                        | ✓   |
| E15                                 | first clause holds on every board we have — worst side is 4 against a wall at 8; the second is unreached rather than met [Phase 50]                                                | ~   |
| N4                                  | fixed 2026-09-08 — a card carried off the board is refused at the gesture and stays in hand, the same as one from the palette [board-ux §3]                                        | ✓   |
| N2                                  | fixed 2026-09-07 (`109a389`) — the reach and the layout's pitch are one `snapUp`                                                                                                   | ✓   |
| N4                                  | fixed 2026-09-07 (`27767c3`) — grown extents clear each other                                                                                                                      | ✓   |
| N9                                  | fixed 2026-09-07 (`ead0177`) — two starters re-laid at 240; all five at 264 for the 192 card [Phase 50]                                                                            | ✓   |
| E13                                 | answered narrower 2026-09-08 — on SELECTED edges only, since with fixed as the default a board-wide mark marks everything [board-ux §4]                                            | ✓   |
| N4a                                 | fixed 2026-09-08 — normalise once at grab, then a snapped delta; a refusal takes the whole selection [board-ux §3]                                                                 | ✓   |
| N5                                  | at most one untouched edge redrawn per nudge [§2.2]                                                                                                                                | ~   |
| E1, E3, E7, E8, E14, N8             |                                                                                                                                                                                    | ✓   |

The two marked ✓ this week were not: E1 was broken for seven commits (`9ddad1d`), and E7's
drop-on-a-dot fixed nothing on 104 of 109 dots (`a40720d`).

## 10. What these stories deliberately do not say

- **Nothing about the auto-layout's taste.** Whether `arrange` produces a good picture is a
  separate question from whether placement behaves predictably. N9 only says what it must
  not leave behind.
- **Nothing about the numbers.** No story here changes if every figure on the board is
  wrong, and none is satisfied by a figure being right.
- **Nothing about which components may connect to which.** Invariant 7: `accepts` ranks the
  menu and never blocks a connection, and no story here asks for a refusal.
- **No shortcuts, no chrome, no colours.** `docs/reference/UI.md` owns the visual language; these are
  about behaviour that would survive a re-skin.

## 11. The decisions these stories take

Named because they are choices rather than descriptions, and a story is the wrong place to
hide one.

1. **N4 forbids overlap at the GESTURE, and a refused drop keeps the card in hand**
   _(decided 2026-09-07)_. Three alternatives were on the table: a card that stops against
   its neighbour like a wall, a card that slides to the nearest free cell after release, and
   a drop that returns the card to where the drag began. All three either end the gesture or
   move the card after it was let go. Carrying is the only one where the card is always
   exactly where it was put AND a long drag never ends in nothing — and it makes moving a
   card and placing one from the palette the same act, which is one behaviour to learn
   rather than two.

   The consequence to know before building it: a move is written continuously today, as the
   card is dragged, and this needs it written once, when the card lands. The board already
   draws from a provisional design while an edge end is in the air, so the mechanism is
   there.

   **Built 2026-09-08, and the mechanism was not the one named above.**
   `designWithPendingEnd` carries an edge set and routes, never positions, so it could not
   carry a carried card's provisional change — which IS a position. What the carry pushes is
   a whole provisional `Design`, and every reader that takes positions from one follows it
   without being told a gesture is running: the edges on the carried card, the group panels,
   the labels, the highlights. Drawing the carry above everything came free with it, because
   `LayoutHint.layer` is a sidecar field and `placedNodes` already sorts by it for the
   painter and the picker at once.

   **The margin is one grid step and it is measured on the drawn extent**, which is the half
   that ties this to the face redesign. Measuring the CARD would be simpler and would leave the board still looking
   overlapped — at the gap the grow gesture uses today, one node's marks already sit on the
   card below it. Measuring what is drawn also settles two open things at once: it deletes
   the shared click band (node audit §4) by construction, since two cards can no longer be
   close enough to share one, and it makes the crest's overhang a thing the rule already
   accounts for rather than a new case.

   **One GRID step, not whichever step the user selected** _(clarified 2026-09-08, after
   the first build read it the other way)_. Under the selected step the rule turns on the
   board's own output: the grow gesture reaches 240 down at step 48 and 288 at step 96,
   leaving 41 and 89 of clearance against margins of 48 and 96, so growing UPWARD refuses at
   both. N4 is about cards not LOOKING overlapped, and the eye does not know what snap step
   somebody picked — a coarse step is a placement convenience, not a claim that cards must
   sit further apart.

   **What the margin costs is that arrange has to satisfy it too**, and today it does not:
   the layout computes exactly 24 and `movesTo` then snaps the positions, which pulls the row
   pitch from 199 down to 192 and the clearance to 17 — at every step on the ladder. So the
   snap has to happen INSIDE the layout, before it commits to a pitch. That was already the
   node audit's second recommendation; the margin is what makes it a prerequisite rather than
   a tidy-up.

   And it is not retroactive. Two shipped starters are authored with their drawn extents
   overlapping by 7 units, which is N4c doing its job on our own corpus: they open, they
   draw, and an arrange is what cleans them up. **The rule therefore judges the violations a
   drag CREATES rather than the state of the whole board** _(decided 2026-09-07)_ — the
   alternative, an absolute test, freezes both cards of any pre-existing overlap, because
   every position they could be dropped in still has them too close.

2. **E2 and E3 make the FACE mean "no opinion" and the DOT mean "here"** _(decided
   2026-09-07)_. That is a behaviour change: today the source side is fixed on every edge
   dragged out, fixed or not. Two alternatives were weighed. Keeping the source side is
   defensible — the side you pulled from is a thing you chose — but it is measured as the
   worst of the three configurations [§3], and it makes E2 unreachable, since there would
   be no way to say "you choose" about the source end. Fixing nothing from a drag at all
   would leave the board never surprising anybody, and would make the dots it draws mean
   nothing.

   One rule, both ends, both gestures: a drop on a dot attaches there and stays; a drop on
   a face hands that end to the router and leaves it there.

   **Superseded the next day, and by measurement rather than by argument** _(2026-09-08)_.
   The half that survives is the dot: a release on one is a statement and beats what the
   router would have chosen. The half that goes is the face meaning "you choose, for ever".
   Every edge now starts FIXED at both ends, at the sides the router would have given it
   anyway — so connecting moves no line, and the line then holds. On the one hand-built
   board here, all-floating flips a side 16 times over a full sweep against zero for
   all-fixed, and the worst card cutting during a drag goes DOWN. The authored starters say
   the opposite about cutting and are the wrong instrument, which §3 of
   `docs/evidence/scope-edge-placement.md` says of itself. This does not reverse the
   measurement above it: what was dominated was fixing the side you PULLED from, chosen
   before the drop point was known. These sides are read after the release, off the
   resolved layout.

3. ~~**N8 keeps fixed sides through a move and discards bends.**~~ — **settled 2026-09-08 by
   measurement, and the other way.** A move now releases the ends of the card that moved and
   keeps the far ones. The alternative it beat was not the original — keeping everything
   became untenable once fixed was the default — but releasing every side that had
   REVERSED, which recovers the same line length by reintroducing three quarters of the
   flips. This one reintroduces none, because it never looks at a card nobody touched.
   _Superseded 2026-09-10 by ADR-039. The board chooses again for its own ends on the moved
   card. A pin stays, and a bend stays._
4. **E13 asks for a visible mark on a fixed end.** The alternative was to make fixing so
   rare that it needs no mark. **Measured 2026-09-08 and the alternative loses:** a candidate
   was drawn and pointed at `placement-testbed`, the one board here somebody built by hand,
   and one of its seven edges is fixed at both ends. A drawn board runs four times the
   corpus's density, so the mark has a subject — and two marks on a seven-edge board is quiet
   by arithmetic rather than by styling, which is the case for building it. What is still
   open is what it looks like: the first candidate was a two-pixel tick in the card's own
   outline colour, and it was quiet enough that its own author read two screenshots as
   identical. Legible to somebody looking for it is the bar.
   `docs/evidence/scope-board-ux.md` §4

5. **N6 asks for hysteresis on the side choice, and the E2 inversion set it to infinity**
   _(2026-09-08)_. The cost this entry warned about — two boards with cards in identical
   positions drawing an edge differently, depending on how each got there — is no longer
   hypothetical. It is what a fixed side IS, and every edge has two. So the open question
   is not whether to have hysteresis but where to set it, and today it is set at never.

   **The price of never, measured:** after a dozen card moves, half or more of every end on
   five of six boards is held to a side that disagrees with where the cards now are.
   `docs/evidence/testbeds/stale-sides.ts` produces it. Releasing a side the moment it stops
   being natural is not the repair — that is the floating behaviour the inversion removed,
   flip for flip. What would work is recording WHO chose a side and ageing out only the
   board's own picks, which restores the distinction the inversion destroyed: absence used
   to mean "the board chose". `docs/evidence/scope-board-ux.md` §4b
   _Superseded 2026-09-10 by ADR-039. The distinction is back at no schema cost. A dot
   writes a `slot` and a face never does, so `slot` records who chose._

## 12. Labels on an edge

This section replaces the rule "a label sits ON the line". That rule came from the code of
`src/render/edge-labels.ts` and never had a section here. It failed on a short edge. The label
was wider than the edge, so its plate hid the whole line and the cards cut off both ends of the
text. It also failed on a vertical edge, where the line went through the text.

A label is the text that a person typed on an edge, or the network time of the edge. Each edge has
up to two. The rules below say where the board draws them.

1. **L1. The line stays visible.** A label never sits on a line. The board draws it beside the
   line, and the line is whole from one card to the other.
2. **L2. A label never covers another line, another label, a mark on an edge, or the text of a
   card.** A spot is clear when none of them is under the plate of the label. A mark on an edge
   is a disc that shows a finding or the mode of the edge. L10 says how far a plate can go onto
   the frame of a card. No label and no icon goes in the part of the screen that the bottom
   panel covers, because the panel hides it.
3. **L3. The longest straight run of the line holds the label.** The board puts the plate in
   the middle of the run. If the longest run has no clear spot, the board tries the next longest
   run.
4. **L4. The plate sits beside the run, at a fixed gap.** On a horizontal run the label sits
   above the line, or below it if that spot is not clear. On a vertical run it sits to the
   right of the line, then to the left. The near edge of the plate is the gap from the line. A
   mark disc on the run lifts the plate: the gap is then the radius of the disc plus 3 pixels.
5. **L5. The plate fits the run along its length.** Beside a horizontal run, the plate is
   never wider than the run. Beside a vertical run, the plate is never taller than the run and
   never wider than 200 pixels, the reveal width. If no spot is free at that width, the board
   tries a plate half as wide. A label that is too long wraps onto two lines, never three, and
   the board does not shorten it.
6. **L6. A label that does not fit becomes an icon on its line.** The icon is a disc like the
   other marks on an edge, with a speech bubble in it, for all the text of the edge. L2
   and L3 place it: first at the middle of the longest run, then along the run. It is never
   on a card, a mark, a plate or another line. The pointer on the icon opens the edge panel with
   the complete label.
7. **L7. A selected edge shows its label.** The board draws the label above the cards at the
   first spot, up to 200 pixels wide, and it can cover other marks. If no spot is free for the
   icon, the board also draws the label when the pointer is on the edge.
8. **L8. Two labels on one edge keep together.** They sit on the same side of the same run, or
   in one icon. One plate is above the other, and the first label of the edge is the first in
   the stack.
9. **L9. Order decides between edges.** A placed label or icon counts as a plate for the next
   edge, in the order of the edges in the design. The same design always gives the same board.
10. **L10. A plate can go a little onto a card.** It can go past each end of its run by 12 world
    units, the padding between a card frame and its text (`BODY_INSET`). The plate is above the
    cards, and it never reaches a title, a figure or a mark.

The text of a label is always complete in the edge panel, whatever the board draws.

`src/board/edge-label-placement.ts` holds the rules and is pure. `src/render/edge-labels.ts`
measures the text and draws the answer.
