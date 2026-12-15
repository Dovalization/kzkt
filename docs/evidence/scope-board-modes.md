# Board modes

**Date:** 2026-12-13. **Status:** reversed the same day. The board has one mode.

This is the text of section 6 of `docs/reference/UI.md` on 2026-12-13, with its note of that day. It
moved here on 2026-12-15, word for word. Section 6 of `UI.md` now says that the board has one mode, and links here.

### Reversed on 2026-12-13: the board has one mode

This note does not change the text after it, which is the record of the two modes.

The modes failed the test that this section sets. A click selected in both modes. In Edit, no
click picked a field, and the board was not an index into the panel. Edit stopped the drag of
cards and edges, and it kept the inspector open. Nothing else changed. By the words of this
section, a mode that does no more than lock the drag is a preference.

The board now does what Layout did. A click selects, and a drag moves cards and edges. A card does
not move until the pointer travels past the click threshold, so a click does not move a card. The
inspector opens on a selection when the saved preference says so. It closes when the selection is
empty, and nothing keeps it open. The switch, the keys `1` and `2`, and `BoardMode` are gone.

**A possible later mode, not a plan.** In Blender, a mode changes what a click on a part means. A
KZKT mode can pass the test of this section in the same way. In that mode, a click on a figure of
a card opens the field that sets the figure.

**Two modes, and the simulation runs in both.** Inspired by Blender, where the same selection
means something different depending on the mode you are in, and the header always says which.

| Mode       | What a click is for                           | What recedes           |
| ---------- | --------------------------------------------- | ---------------------- |
| **Layout** | Arranging: place, connect, move, group, route | The inspector's fields |
| **Edit**   | Tuning: the numbers on a node or an edge      | The placement controls |

The test a mode has to pass is that **the same click means something different in each**. A
mode that only moves focus between panels is a preference wearing a costume, and would be
better as a preference. Layout and Edit pass it: in one a click picks up a thing, in the
other it picks a field, and the board becomes an index into the panel.

### Two things that were proposed and are not here

**Simulation is not a mode.** It was the third of the original three and it dissolved rather
than being rejected: the simulation controls are present in every mode, so "focused on the
simulation controls" is not a state anybody is in or out of. A mode whose distinguishing
feature is available in all the others is not distinguishing anything.

**Nothing auto-pauses.** The first sketch had Layout and Edit pausing the running
simulation, on Blender's model where playback stops when you enter Edit Mode. It is dropped,
and the reason is worth keeping: this product's whole claim is that you change something and
watch what happens. The solve is pure and instant, so a design edited while the traffic runs
answers immediately — pausing on the way in would take away the feedback that is the point of
having a board at all.

### An edge's controls come with selection, with no sub-mode

Click an edge and it offers everything at once: a disc on each end to grab that end, and a
bar across every straight segment to slide it. One gesture, and the same one that shows the
inspector.

**There was a sub-mode here and it is gone.** The route opened on a double-click or Enter and
closed on Escape, with selection buying the two ends and the segments waiting to be asked for —
which is Excalidraw's line editor exactly. draw.io, Lucidchart and Visio all put a handle on
every segment and let selection alone keep them away; Excalidraw is the outlier, and following
the outlier was the mistake. The argument for it was noise, and the argument was better than
the thing it bought: a dozen bars on one line does read as a control panel, but the entry
gesture was undiscoverable, and a user who clicks an edge and sees two discs has no way to
learn that a second click means more. A control nobody finds is worth less than a busy line.

**The noise is accepted rather than solved.** A long route shows a bar per segment once selected.
It is one edge at a time — selecting another deselects the first — and `getSegmentHandles` already
drops the segments with no room for a bar, so the count tracks what there is space to draw.

The naming hazard this section used to guard against goes with it: there is now one thing
called a mode, at one scale.

### Where the switch lives, and its keys

**A segmented control at the far left of the traffic bar** — the row directly above the
board, which is where Blender puts its mode selector: first in reading order, before
everything it governs. Two segments both visible, rather than a dropdown that hides one of
two behind a click. `SegmentedControl` already exists and already argues in its own docstring
why it is a radio group rather than a toggle group.

**`1` selects Layout and `2` selects Edit.** Direct selection rather than one key that
toggles: it is Blender's own vocabulary for picking a sub-mode, it survives a third mode if
one ever appears, and a toggle has a state the user has to track where a direct key does
not. The digits are printed on the segments, which is the half that makes a key learnable —
Blender's dropdown does the same job.

**Not `Tab`, and that is a constraint rather than a preference.** In a browser `Tab` is focus
traversal; taking it breaks keyboard navigation, and the story suite runs axe at
`test: "error"`. Blender is not in a browser and can afford it.

### Both modes have the palette, and using it opens Layout

A mode must not gate a capability — that is the same shape as the "configure before you can
run" step this project rules out, and somebody in Edit who wants one more node should not
have to know about modes to get it.

Arming a component moves you to Layout rather than placing it from Edit, which keeps the
invariant rather than breaking it: by the time a ghost is following the pointer you ARE
arranging, so the click that puts it down means what Layout says a click means. The cost is
one jarring moment — a pinned inspector un-pins — and that is worth less than a shortcut
that does nothing in half the app.

### Asking for something Layout owns moves you there

The palette establishes it: **a mode must not gate a capability.** Arming a component
from Edit moves you to Layout and carries it, rather than refusing.

Route-editing was the second thing to follow this rule and it learned it the hard way.
Pressing Enter on a selected edge in Edit set the route open and drew nothing, because
the controls it opens are geometry — a silent no-op, which is the one answer a key must
never give. The fix was to switch to Layout first; the sub-mode has since gone entirely,
so what is left is the lesson rather than a second example.

The general rule: **Edit takes away gestures, never capabilities.** A drag that would
move something is refused, because that is what Edit is for. A request for a Layout tool
is granted by going there — the mode is a consequence of what you are doing, not a gate
on what you can do.

### Edit keeps the board, live and fully lit

Dimming it fails the same test that killed the auto-pause. Edit is where somebody changes a
service time and wants to see what happens, and the board is where "what happens" is visible:
the card's figures, the edge widths, a finding appearing. A dimmed board hides the feedback
that makes the edit worth making.

What changes instead is what earns Edit its keep: **the board is read-only as GEOMETRY and
live as an INSTRUMENT.** Nodes do not drag, edges do not reconnect or reroute, and the
inspector is pinned open rather than following the selection. A click picks a subject to
tune instead of picking a thing up — the sharp difference the mode test demands — and it
ends the standing annoyance of nudging a node when you meant to click it.

Layout is the exact mirror: geometry live, inspector receding to selection-driven, palette
prominent. Panning, zooming and the replica stepper work in both, because looking is not
arranging and a replica count is a value rather than a position.

### Not yet decided

- Whether Layout should also freeze the things Edit owns, mirroring the other way. Today it
  does not: every field the inspector shows is editable in both, and only geometry is gated.
  The asymmetry may be right — a number is a smaller commitment than a position — but it has
  not been argued.
- Whether a mode belongs to the user or the document. It is stored nowhere today: the board
  opens in Layout on each load, and only the two panel states persist (`localStorage`). The
  reading is that a mode is a way of working rather than a property of a design.
