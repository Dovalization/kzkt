import { ZOOM_STEP_FACTOR } from "@/board/camera";
import { snapPoint } from "@/board/grid";
import { isPaletteShortcut, subscribeToBoardKeys } from "@/board/interaction/board-keys";
import { planBringToFront, planSendToBack } from "@/board/interaction/layer-commands";
import { buildNudgedPositions } from "@/board/interaction/move-landing";
import { buildMoveDesign, planNodeMove } from "@/board/interaction/move-nodes";
import { collectGroupMemberNodeIds, resolvePositions } from "@/board/layout";
import {
  buildGroupSelection,
  buildNodeSelection,
  EMPTY_SELECTION,
  type InteractionStore,
} from "@/board/store";
import { type DesignStore } from "@/design/store";
import { plural } from "@/shared/lib/format";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";
import type { ComponentDefinition } from "kzkt/registry/component";

/** Far enough that a copy reads as a second card, not a misaligned first one. */
const DUPLICATE_OFFSET = 40;

/**
 * Keys, translated into commands.
 *
 * Its own module rather than more of `viewport-controls`, and the seam is the
 * one that file already draws: that one turns POINTER state into gestures, and
 * a gesture has a position, a target and a lifetime. A key press has none of
 * those. It also listens on `window` rather than the board host, because the
 * canvas is not focusable — nothing on the board can hold focus, so a listener
 * scoped to it would never fire.
 */

export interface KeyboardControlsOptions {
  interaction: InteractionStore;
  design: DesignStore;
  components: ReadonlyMap<string, ComponentDefinition>;
}

/**
 * Whether the key belongs to whatever the user is typing into.
 *
 * The inspector is full of text and number fields, so an unguarded Backspace
 * would delete the selected node instead of a digit — destroying a design while
 * someone edits a timeout. Guarded on the TARGET rather than on a mode flag,
 * because there is no mode: the fields and the board are on screen together.
 */
const isTyping = (event: KeyboardEvent): boolean => {
  const { target } = event;
  if (target instanceof HTMLInputElement && target.type === "range") {
    return SLIDER_KEYS.has(event.key);
  }

  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement)
  );
};

/** The keys a range input moves on. Every other key, undo and Delete with them, is the board's. */
const SLIDER_KEYS: ReadonlySet<string> = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

/**
 * Marks the name field that a placement focused, until the user types in it. The focus came from
 * the board, so until then Escape, Delete and undo still reach the board: a user who places a card
 * and presses Cmd+Z means the placement, not the empty field.
 */
export const PLACEMENT_FOCUS_ATTRIBUTE = "data-placement-focus";

const isBoardKeyInPlacedName = (event: KeyboardEvent, isAccel: boolean): boolean =>
  event.target instanceof HTMLElement &&
  event.target.hasAttribute(PLACEMENT_FOCUS_ATTRIBUTE) &&
  (event.key === "Escape" ||
    event.key === "Backspace" ||
    event.key === "Delete" ||
    (isAccel && ["z", "y"].includes(event.key.toLowerCase())));

/**
 * "deleted 2 nodes · 1 edge" — what the history entry is called. A group is
 * worded separately ("dissolved", not "deleted") because `removeGroup` is
 * organisational only — its children survive, only ungrouped — and a shared
 * verb would claim otherwise.
 */
const describeDeletion = (nodes: number, edges: number, groups: number): string => {
  const removed = [
    nodes > 0 ? plural(nodes, "node", "nodes") : "",
    edges > 0 ? plural(edges, "edge", "edges") : "",
  ].filter(Boolean);

  const parts = [
    removed.length > 0 ? `deleted ${removed.join(" · ")}` : "",
    groups > 0 ? `ungrouped ${plural(groups, "group", "groups")}` : "",
  ].filter(Boolean);

  return parts.join(", ");
};

/**
 * What deleting a selection actually dispatches, or nothing if it names nothing.
 *
 * Pure, and exported for its own test rather than for reuse — the rest of this
 * module is `window` listeners, and the suite runs in node with no DOM. The two
 * rules worth fixing both live here.
 *
 * EDGES FIRST. `removeNode` cascades the edges attached to it, because an edge
 * with a missing endpoint is an invalid design rather than a lesser one, and
 * `removeEdge` throws on an id that is already gone. Nodes first would therefore
 * throw whenever a selection held a node and one of its own edges — which is
 * exactly what a marquee across two connected nodes produces.
 *
 * FILTERED against the live design, because a selection outlives what it names:
 * the history timeline can move the document under a selection made before it.
 */
export const planRemoveSelection = (
  design: Design,
  selection: {
    nodes: ReadonlySet<string>;
    edges: ReadonlySet<string>;
    groups: ReadonlySet<string>;
  },
): { commands: Command[]; label: string } | undefined => {
  const edgeIds = [...selection.edges].filter((id) => design.edges.some((edge) => edge.id === id));
  const nodeIds = [...selection.nodes].filter((id) => design.nodes.some((node) => node.id === id));
  const groupIds = [...selection.groups].filter((id) =>
    (design.groups ?? []).some((group) => group.id === id),
  );
  if (edgeIds.length === 0 && nodeIds.length === 0 && groupIds.length === 0) return undefined;

  return {
    commands: [
      ...edgeIds.map((edgeId): Command => ({ op: "removeEdge", edgeId })),
      ...nodeIds.map((nodeId): Command => ({ op: "removeNode", nodeId })),
      ...groupIds.map((groupId): Command => ({ op: "removeGroup", groupId })),
    ],
    label: describeDeletion(nodeIds.length, edgeIds.length, groupIds.length),
  };
};

/**
 * What grouping the selection dispatches, or nothing if there is nothing to
 * group. Pure, for the same reason `planRemoveSelection` is.
 *
 * Requires two or more nodes, matching Phase 6's own "done
 * when": a box around one node says nothing that selecting the node alone
 * doesn't already. `setGroup` itself enforces no minimum — this is a board
 * affordance's choice, not a schema rule.
 */
export const planGroup = (
  design: Design,
  selection: { nodes: ReadonlySet<string> },
  groupId: string,
): { command: Command; groupId: string; label: string } | undefined => {
  const nodeIds = [...selection.nodes].filter((id) => design.nodes.some((node) => node.id === id));
  if (nodeIds.length < 2) return undefined;

  return {
    command: {
      op: "setGroup",
      group: { id: groupId, label: "New group", tags: [], childIds: nodeIds },
    },
    groupId,
    label: `grouped ${String(nodeIds.length)} nodes`,
  };
};

/**
 * The groups a selection would dissolve, or nothing if it names none.
 *
 * **A selected NODE dissolves the group it is in**, not only a selected group.
 * Selecting a group at all means clicking its own region, away from every node
 * in it — which is a small target on a tight group and no target at all on one
 * whose members fill it. Reaching a group through a node it contains is the way
 * every other tool spells this, and the group is unambiguous: membership is
 * direct, so a node is in at most the groups that name it.
 *
 * DIRECT membership only. `childIds` may name another group — nesting is
 * schema-legal — but no UI creates that shape, so recursing here would resolve
 * a relationship nobody can author yet. `collectGroupMemberNodeIds` recurses because
 * dragging a group has to move everything under it; this does not, for the same
 * reason the matcher does not.
 */
export const planUngroup = (
  design: Design,
  selection: { nodes: ReadonlySet<string>; groups: ReadonlySet<string> },
): { commands: Command[]; label: string; nodeIds: string[] } | undefined => {
  const dissolving = (design.groups ?? []).filter(
    (group) =>
      selection.groups.has(group.id) || group.childIds.some((id) => selection.nodes.has(id)),
  );
  if (dissolving.length === 0) return undefined;

  return {
    commands: dissolving.map((group): Command => ({ op: "removeGroup", groupId: group.id })),
    // The members, so what you dissolved stays in your hands. Clearing instead
    // would answer "ungroup these" by handing back nothing, and the nodes are
    // the only thing left that the group used to be.
    nodeIds: dissolving.flatMap((group) => collectGroupMemberNodeIds(design, group)),
    label: `ungrouped ${plural(dissolving.length, "group", "groups")}`,
  };
};

/**
 * Copies of the selected nodes, offset so they do not land under the originals.
 * Pure, for the same reason `planRemoveSelection` is.
 *
 * **No new `Command`.** Step 5.5 was scoped believing duplicate needed one, with
 * an inverse and coalescing semantics of its own; it does not. `addNode` already
 * carries the whole `NodeInstance` AND its layout, and its inverse is
 * `removeNode` — so a duplicate is the command that already exists, applied to a
 * copy under a fresh id. Several of them batch, like every other multi-part edit.
 *
 * Edges are NOT copied. "Duplicate this node" is a different request from
 * "duplicate this subgraph", and guessing which endpoints to rewire has no right
 * answer for a copy that is not connected to anything yet.
 *
 * Params are cloned by reference into a new object, which is safe because every
 * command that changes one replaces the value rather than mutating it — invariant
 * 3 keeps params sparse by rewriting, never by editing in place.
 */
export const planDuplicate = (
  design: Design,
  selection: { nodes: ReadonlySet<string> },
  positions: ReadonlyMap<string, Point>,
  newId: () => string,
): { commands: Command[]; label: string; nodeIds: string[] } | undefined => {
  const originals = design.nodes.filter((node) => selection.nodes.has(node.id));
  if (originals.length === 0) return undefined;

  const copies = originals.map((node) => {
    const position = positions.get(node.id);
    const copy = { ...node, id: newId() };
    return {
      command: {
        op: "addNode" as const,
        node: copy,
        ...(position === undefined
          ? {}
          : { layout: { x: position.x + DUPLICATE_OFFSET, y: position.y + DUPLICATE_OFFSET } }),
      },
      id: copy.id,
    };
  });

  return {
    commands: copies.map((each) => each.command),
    nodeIds: copies.map((each) => each.id),
    label: originals.length === 1 ? "duplicated a node" : `duplicated ${originals.length} nodes`,
  };
};

/**
 * One grid step per press, in the direction the key names — in WORLD units.
 *
 * A lookup rather than four branches, and it serves two things that turn out to
 * be the same gesture: nudging a component that has not been placed yet, and
 * nudging the ones that have. Placement is reachable with no pointer at all —
 * `⌘⇧P`, type, `⏎`, nudge, click — and so is tidying a layout afterwards.
 *
 * **Up is `+y`, which is the opposite of what a screen-space habit writes.**
 * `projection.ts` maps world `y` to `centerY - …`, so the board's axis runs the
 * maths way and a `-1` for `ArrowUp` sends the node down the screen. Shipped
 * that way once; `placement-gesture.test.ts` is what stops it happening twice.
 */
export const NUDGE: Record<string, { x: number; y: number } | undefined> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: -1 },
};

/** Everything selected, removed as ONE history entry. */
export const removeSelection = ({
  interaction,
  design,
}: Pick<KeyboardControlsOptions, "interaction" | "design">): void => {
  const { selection, setSelection, recordDeletion } = interaction.getState();
  const deletion = planRemoveSelection(design.getState().design, selection);
  if (!deletion) return;

  const { commands, label } = deletion;
  design.getState().dispatch({ op: "batch", label, commands }, label);
  // Nothing it named exists any more, and a selection of ghosts makes the
  // inspector render a panel for a node that is gone.
  setSelection(EMPTY_SELECTION);
  const isOnlyGroups = commands.every(({ op }) => op === "removeGroup");
  recordDeletion(isOnlyGroups ? "ungrouped" : "deleted");
};

export function attachKeyboardControls({
  interaction,
  design,
  components,
}: KeyboardControlsOptions): () => void {
  /** The selected nodes, boxed into a freshly minted group and selected. */
  const onGroupKey = () => {
    const { selection, setSelection } = interaction.getState();
    const grouping = planGroup(design.getState().design, selection, crypto.randomUUID());
    if (!grouping) return;

    design.getState().dispatch(grouping.command, grouping.label);
    setSelection(buildGroupSelection(grouping.groupId));
  };

  /** A copy of each selected node, which the selection then holds, so a second press stacks. */
  const onDuplicateKey = () => {
    const document = design.getState().design;
    const { selection, setSelection } = interaction.getState();
    const duplication = planDuplicate(document, selection, resolvePositions(document), () =>
      crypto.randomUUID(),
    );
    if (!duplication) return;

    design
      .getState()
      .dispatch(
        { op: "batch", label: duplication.label, commands: duplication.commands },
        duplication.label,
      );
    setSelection(buildNodeSelection(duplication.nodeIds));
  };

  const onSelectAllKey = () => {
    const nodeIds = design.getState().design.nodes.map(({ id }) => id);
    interaction.getState().setSelection(buildNodeSelection(nodeIds));
  };

  /** The selected nodes, to the front or to the back of the paint order. */
  const onLayerKey = (plan: typeof planBringToFront) => {
    const restack = plan(design.getState().design, interaction.getState().selection);
    if (!restack) return;

    design
      .getState()
      .dispatch({ op: "batch", label: restack.label, commands: restack.commands }, restack.label);
  };

  /** The group under the selection, dissolved — and its members handed back. */
  const onUngroupKey = () => {
    const { selection, setSelection } = interaction.getState();
    const dissolution = planUngroup(design.getState().design, selection);
    if (!dissolution) return;

    design
      .getState()
      .dispatch(
        { op: "batch", label: dissolution.label, commands: dissolution.commands },
        dissolution.label,
      );
    setSelection(buildNodeSelection(dissolution.nodeIds));
  };

  /**
   * The selection, moved one grid step. The same command a drag emits.
   *
   * `planNodeMove` snaps and drops the nodes that did not move, so a nudge
   * is a drag with a delta of exactly one cell — which is what keeps a node
   * pushed by the arrows on the same coordinates as one dragged there.
   *
   * Coalesced by the SELECTION, so a burst of presses is one undo. `coalesceKey`
   * folds into the previous entry only, so a nudge after some other edit starts
   * a new one rather than reaching back past it.
   */
  const onNudgeKey = (direction: { x: number; y: number }) => {
    const { selection, snapStep } = interaction.getState();
    const nodeIds = [...selection.nodes];
    if (nodeIds.length === 0) return;

    const target = buildMoveDesign(design.getState().design);
    const settled = new Map(
      [...target.positions].map(
        ([nodeId, position]) => [nodeId, snapPoint(position, snapStep)] as const,
      ),
    );
    const moves = planNodeMove(
      target,
      buildNudgedPositions(settled, nodeIds, {
        x: direction.x * snapStep,
        y: direction.y * snapStep,
      }),
      snapStep,
      components,
    );
    if (moves.length === 0) return;

    const label = moves.length > 1 ? "moved nodes" : "moved node";
    design.getState().dispatch({ op: "batch", label, commands: moves }, label, {
      coalesceKey: `nudge:${nodeIds.join(",")}`,
    });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // `metaKey` on a Mac and `ctrlKey` everywhere else. Both are accepted on
    // both platforms rather than sniffed, because getting it wrong is silent.
    const isAccel = event.metaKey || event.ctrlKey;

    /*
     * The component palette, on the shortcut a command palette has everywhere.
     *
     * ABOVE the typing guard, and that placement is the point: what this opens
     * is a search field, so it has to work from inside one — including from the
     * inspector, where somebody naming a node reaches for the next component.
     */
    if (isPaletteShortcut(event)) {
      event.preventDefault();
      const { isPaletteOpen, setPaletteOpen } = interaction.getState();
      setPaletteOpen(!isPaletteOpen);
      return;
    }

    /*
     * A held component takes the arrows and Escape, ahead of everything.
     *
     * Above the typing guard because nothing in the palette has focus by then —
     * it closed when the component was taken — and above the accel keys because
     * a placement is a mode, and a mode's own keys win while it is on.
     */
    const gesture = interaction.getState().gesture;

    // A kept panel is what Escape closes first. The selection under it stays.
    if (event.key === "Escape" && interaction.getState().kept !== undefined) {
      event.preventDefault();
      interaction.getState().setKept(undefined);
      return;
    }

    /*
     * An edge end being held takes Escape and Delete, ahead of everything.
     *
     * Escape puts it back, and putting it back is doing nothing: the document
     * still says what it always said, because a reconnect writes nothing until
     * it lands. Delete removes the edge outright, which is the other thing
     * somebody holding a loose end plainly means.
     */
    if (gesture.kind === "edgeEnd") {
      if (event.key === "Escape") {
        event.preventDefault();
        interaction.getState().setGesture({ kind: "idle" });
        return;
      }

      /*
       * Delete waits on the typing guard, where Escape above it does not.
       *
       * The `placing` branch below can sit over that guard because "nothing in
       * the palette has focus by then — it closed when the component was
       * taken". A held END is the case that breaks the assumption: let go over
       * empty board it OUTLIVES the pointer, standing while the palette asks
       * what it should reach — so the search field has focus and a Backspace in
       * it is somebody fixing a typo. Unguarded, correcting "sql" deleted the
       * edge, which is the exact failure `isTyping` was written for.
       *
       * Escape is safe over the guard because it means the same thing in both
       * places: put this back. `cmdk` closes the palette on it and the gesture
       * ends, which is one dismissal rather than two readings of one key.
       */
      if ((event.key === "Backspace" || event.key === "Delete") && !isTyping(event)) {
        event.preventDefault();
        interaction.getState().setGesture({ kind: "idle" });
        const label = "deleted edge";
        design
          .getState()
          .dispatch(
            { op: "batch", label, commands: [{ op: "removeEdge", edgeId: gesture.edgeId }] },
            label,
          );
        interaction.getState().recordDeletion("deleted");
        return;
      }
    }

    /*
     * A moved selection takes Escape, and putting it back is doing nothing.
     *
     * The same rule a held edge end follows above: a move writes nothing until
     * it lands, so abandoning one leaves the document saying what it always
     * said. It reaches a key at all because a refused release keeps the cards in
     * hand — at which point Escape is the ONLY way out, since the pointer that
     * would have ended the gesture already came up.
     *
     * A new edge and a marquee write nothing until they land either, so Escape
     * puts them back too, and the selection stays what it was.
     */
    const isAbandonedByEscape =
      gesture.kind === "move" || gesture.kind === "newEdge" || gesture.kind === "marquee";
    if (isAbandonedByEscape && event.key === "Escape") {
      event.preventDefault();
      interaction.getState().setGesture({ kind: "idle" });
      return;
    }

    if (gesture.kind === "placement") {
      if (event.key === "Escape") {
        event.preventDefault();
        interaction.getState().setGesture({ kind: "idle" });
        return;
      }

      const direction = NUDGE[event.key];
      if (direction) {
        event.preventDefault();
        // The same ladder the pointer snaps to, so nudging and dragging cannot
        // put two nodes on coordinates that disagree.
        const { snapStep, setGesture } = interaction.getState();
        setGesture({
          ...gesture,
          at: {
            x: gesture.at.x + direction.x * snapStep,
            y: gesture.at.y + direction.y * snapStep,
          },
        });
        return;
      }
    }

    if (isTyping(event) && !isBoardKeyInPlacedName(event, isAccel)) return;

    /*
     * Escape drops the selection.
     *
     * The only way out was clicking empty board, which the inspector makes
     * awkward: selecting opens it over a third of the canvas, and the empty
     * board left to click may be under the panel that opened. Below the typing
     * guard so it never fights a field, and below the placement and move branches above, which
     * claims Escape first because a gesture's own keys win while it is on.
     */
    if (event.key === "Escape") {
      event.preventDefault();
      interaction.getState().setSelection(EMPTY_SELECTION);
      return;
    }

    if (isAccel && event.key.toLowerCase() === "z") {
      event.preventDefault();
      // Shift is redo, which is the convention everywhere except Windows, where
      // Ctrl+Y is also expected. `redo` has been on the store as long as `undo`.
      if (event.shiftKey) design.getState().redo();
      else design.getState().undo();
      return;
    }

    if (isAccel && event.key.toLowerCase() === "y") {
      event.preventDefault();
      design.getState().redo();
      return;
    }

    if (isAccel && event.key.toLowerCase() === "g") {
      event.preventDefault();
      // Shift is ungroup, the pairing every tool with Cmd+G also has.
      if (event.shiftKey) onUngroupKey();
      else onGroupKey();
      return;
    }

    /*
     * Frame the design, and the one way back from a camera that has left it.
     *
     * `panCamera` clamps nothing — only zoom has a range — so the focus can be
     * walked anywhere and the board scrolled empty, with no bound to stop it and
     * nothing to return to. Bounding the pan would be the wrong repair: panning
     * to empty space is how a node gets placed somewhere new.
     *
     * Shift+1 is the shortcut Figma and Excalidraw both use for zoom-to-fit, so
     * a user who has used either already has it. `"!"` is accepted alongside
     * `"1"` because that is what a US layout actually delivers with Shift held,
     * and a shortcut that silently does nothing on the most common keyboard
     * would be worse than not having one.
     */
    /*
     * Zoom about the middle of the board. Below the typing guard, so in a field the browser keeps
     * its own page zoom. On the board it takes that zoom, because the board has its own and the
     * wheel pans (A76). `"="` and `"+"` are one key on most layouts, with and without Shift.
     */
    if (isAccel && (event.key === "=" || event.key === "+" || event.key === "-")) {
      event.preventDefault();
      interaction
        .getState()
        .requestZoom(event.key === "-" ? 1 / ZOOM_STEP_FACTOR : ZOOM_STEP_FACTOR);
      return;
    }

    if (event.shiftKey && (event.key === "1" || event.key === "!")) {
      event.preventDefault();
      interaction.getState().requestFraming();
      return;
    }

    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      removeSelection({ interaction, design });
      return;
    }

    /*
     * The keys a browser or a page also uses, so only while the board has the keyboard. The canvas
     * takes no focus, which makes that the body.
     */
    if (event.target === document.body) {
      const key = event.key.toLowerCase();
      const isPlainAccel = isAccel && !event.shiftKey && !event.altKey;
      const isDuplicateOrSelectAll = key === "d" || key === "a";
      if (isPlainAccel && isDuplicateOrSelectAll) {
        event.preventDefault();
        // A held key would duplicate the copies, again and again, each a step of undo.
        if (event.repeat) return;
        if (key === "d") onDuplicateKey();
        else onSelectAllKey();
        return;
      }

      // AltGr is Ctrl and Alt together, and some layouts write a bracket with it.
      const isCommand = event.metaKey || (event.ctrlKey && !event.altKey);
      const isBracket = event.key === "]" || event.key === "[";
      if (isBracket && !isCommand) {
        event.preventDefault();
        onLayerKey(event.key === "]" ? planBringToFront : planSendToBack);
        return;
      }
    }

    const direction = NUDGE[event.key];
    if (direction) {
      event.preventDefault();
      onNudgeKey(direction);
    }
  };

  return subscribeToBoardKeys(interaction, onKeyDown);
}
