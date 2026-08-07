import { EMPTY_SELECTION, type InteractionStore, selectGroup } from "@/board/store";
import { type DesignStore } from "@/design/store";

import type { Design } from "@/design/design";
import type { Command } from "@/design/history";

/**
 * Keys, translated into commands.
 *
 * Its own module rather than more of `viewport-controls`, and the seam is the
 * one that file already draws: that one turns POINTER state into gestures, and
 * a gesture has a position, a target and a lifetime. A key press has none of
 * those. It also listens on `window` rather than the board host, because the
 * canvas is not focusable — nothing on the board can hold focus, so a listener
 * scoped to it would never fire.
 *
 * ── Why this had to exist ────────────────────────────────────
 *
 * `removeNode`, `removeEdge`, `undo` and `redo` have been in the reducer and
 * the store since Phase 1, tested, with no caller in `components/` or
 * `interaction/` at all. So the running app could add a node and never delete
 * one, and could not take back any edit. That was found by accident — a stray
 * automated click changed an edge's mode and there was no way to put it back —
 * which is the kind of gap a test suite cannot see, because every one of these
 * commands is covered.
 */

export interface KeyboardControlsOptions {
  interaction: InteractionStore;
  design: DesignStore;
}

/**
 * Whether the key belongs to whatever the user is typing into.
 *
 * The inspector is full of text and number fields, so an unguarded Backspace
 * would delete the selected node instead of a digit — destroying a design while
 * someone edits a timeout. Guarded on the TARGET rather than on a mode flag,
 * because there is no mode: the fields and the board are on screen together.
 */
const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement);

/**
 * "deleted 2 nodes · 1 edge" — what the history entry is called. A group is
 * worded separately ("dissolved", not "deleted") because `removeGroup` is
 * organisational only — its children survive, only ungrouped — and a shared
 * verb would claim otherwise.
 */
const deletionLabel = (nodes: number, edges: number, groups: number): string => {
  const removed = [
    nodes > 0 ? `${String(nodes)} node${nodes === 1 ? "" : "s"}` : "",
    edges > 0 ? `${String(edges)} edge${edges === 1 ? "" : "s"}` : "",
  ].filter(Boolean);

  const parts = [
    removed.length > 0 ? `deleted ${removed.join(" · ")}` : "",
    groups > 0 ? `dissolved ${String(groups)} group${groups === 1 ? "" : "s"}` : "",
  ].filter(Boolean);

  return parts.join(", ");
};

/**
 * What deleting a selection actually dispatches, or nothing if it names nothing.
 *
 * Pure, and exported for its own test rather than for reuse — the rest of this
 * module is `window` listeners, and the suite runs in node with no DOM. The two
 * rules worth pinning both live here.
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
export const deletionFor = (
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
    label: deletionLabel(nodeIds.length, edgeIds.length, groupIds.length),
  };
};

/**
 * What grouping the selection dispatches, or nothing if there is nothing to
 * group. Pure, for the same reason `deletionFor` is.
 *
 * Requires two or more nodes, matching `docs/MILESTONE-6.md`'s own "done
 * when": a box around one node says nothing that selecting the node alone
 * doesn't already. `setGroup` itself enforces no minimum — this is a board
 * affordance's choice, not a schema rule.
 */
export const groupingFor = (
  design: Design,
  selection: { nodes: ReadonlySet<string> },
  groupId: string,
): { command: Command; groupId: string; label: string } | undefined => {
  const nodeIds = [...selection.nodes].filter((id) => design.nodes.some((node) => node.id === id));
  if (nodeIds.length < 2) return undefined;

  return {
    command: {
      op: "setGroup",
      group: { id: groupId, label: "New group", tags: [], children: nodeIds },
    },
    groupId,
    label: `grouped ${String(nodeIds.length)} nodes`,
  };
};

export function attachKeyboardControls({
  interaction,
  design,
}: KeyboardControlsOptions): () => void {
  /** Everything selected, removed as ONE history entry. */
  const deleteSelection = () => {
    const { selection, setSelection } = interaction.getState();
    const deletion = deletionFor(design.getState().design, selection);
    if (!deletion) return;

    design
      .getState()
      .dispatch(
        { op: "batch", label: deletion.label, commands: deletion.commands },
        deletion.label,
      );
    // Nothing it named exists any more, and a selection of ghosts makes the
    // inspector render a panel for a node that is gone.
    setSelection(EMPTY_SELECTION);
  };

  /** The selected nodes, boxed into a freshly minted group and selected. */
  const groupSelection = () => {
    const { selection, setSelection } = interaction.getState();
    const grouping = groupingFor(design.getState().design, selection, crypto.randomUUID());
    if (!grouping) return;

    design.getState().dispatch(grouping.command, grouping.label);
    setSelection(selectGroup(grouping.groupId));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (isTyping(event.target)) return;

    // `metaKey` on a Mac and `ctrlKey` everywhere else. Both are accepted on
    // both platforms rather than sniffed, because getting it wrong is silent.
    const isAccel = event.metaKey || event.ctrlKey;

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
      groupSelection();
      return;
    }

    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      deleteSelection();
    }
  };

  window.addEventListener("keydown", onKeyDown);

  return () => {
    window.removeEventListener("keydown", onKeyDown);
  };
}
