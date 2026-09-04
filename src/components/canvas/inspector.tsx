"use client";

import { edgeById, nodeById } from "kzkt/design/lookup";

import { useDesign } from "./design-provider";
import { ArrangePanel } from "./inspector/arrange-panel";
import { ComponentPanel } from "./inspector/component-panel";
import { EdgePanel } from "./inspector/edge-panel";
import { GroupPanel } from "./inspector/group-panel";
import { NodePanel } from "./inspector/node-panel";
import { useInteraction } from "./interaction-provider";
import { components } from "./registry";
import { useSolution } from "./solution-provider";

/**
 * Selection-driven, never node-driven, and never a modal — a popup over the
 * canvas is disqualifying in a simulator, because the reason to touch a
 * parameter is to watch what it does to everything else.
 *
 * Edges get a panel of their own rather than an afterthought behind nodes. The
 * failure model lives on edges — fan-out, timeouts and retries are all edge
 * properties — and a tool that makes them harder to reach than a replica count
 * has quietly decided they matter less.
 *
 * **It also describes what is not there yet.** The palette highlights a
 * catalogue entry, and this states what one IS — summary, caveats and the
 * registry's declared figures — before anything has been placed. That branch
 * wins while the palette is open, because the palette is a dialog over
 * everything and the selection behind it is not what the reader is looking at.
 * `inspector/component-panel.tsx` has why the palette does not show it itself.
 *
 * **The empty state is a sentence now, and it is nearly unreachable.** It used
 * to hold the traffic sweep, on the argument that "nothing selected" was a dead
 * end and a question about the whole design was what belonged there. The panel
 * opens on a selection and closes without one, so that empty state is no longer
 * somewhere a reader lands — it is what they get for opening an empty panel by
 * hand. The sweep went to the traffic control, where the slider it is about
 * already draws the axis it answers on (`headroom.tsx`).
 */
export function Inspector() {
  const selection = useInteraction((state) => state.selection);
  /*
   * The palette's highlight, and then the thing being carried — the panel keeps
   * describing a component from the moment it is pointed at until the moment it
   * becomes a node, at which point the selection below takes over and the same
   * panel says more about the same thing.
   */
  const previewedComponent = useInteraction(
    (state) =>
      state.previewedComponent ??
      (state.gesture.kind === "placing" ? state.gesture.component : undefined),
  );
  const solution = useSolution();

  // Narrower than the whole design: each only re-renders when the selected
  // node or edge itself changes, not on every edit anywhere in the document.
  // Both selectors run unconditionally, ahead of the early returns below —
  // hooks cannot be called conditionally.
  const [edgeId] = [...selection.edges];
  const edge = useDesign((state) => (edgeId ? edgeById(state.design, edgeId) : undefined));

  const [nodeId] = [...selection.nodes];
  const node = useDesign((state) => (nodeId ? nodeById(state.design, nodeId) : undefined));

  const [groupId] = [...selection.groups];
  const group = useDesign((state) =>
    groupId ? state.design.groups?.find((each) => each.id === groupId) : undefined,
  );

  /*
   * The palette wins while it is open, and it is a dialog over everything, so
   * describing the selection behind it would be describing something the reader
   * cannot see. It clears when the palette closes and the selection is back.
   */
  const previewed = previewedComponent ? components.get(previewedComponent) : undefined;
  if (previewed) return <ComponentPanel key={previewed.id} component={previewed} />;

  // Several nodes have no shared numbers to report, so the panel answers the
  // one question a SET can answer — where they sit. Ahead of the node case
  // below, which would otherwise pick the first of them and answer about that.
  if (selection.nodes.size > 1) return <ArrangePanel />;

  if (edge) return <EdgePanel edge={edge} state={solution.edges[edge.id]} />;

  if (group) return <GroupPanel key={group.id} group={group} />;

  const component = node ? components.get(node.component) : undefined;
  if (node && component) {
    // Keyed, so switching nodes remounts rather than re-renders: the blast
    // radius holds a computed answer in local state, and an answer about the
    // node you were just looking at is worse than no answer at all.
    return (
      <NodePanel key={node.id} node={node} component={component} state={solution.nodes[node.id]} />
    );
  }

  return (
    <p className="p-4 text-sm leading-relaxed text-muted-foreground">
      Select a node or an edge to see what it is doing.
    </p>
  );
}
