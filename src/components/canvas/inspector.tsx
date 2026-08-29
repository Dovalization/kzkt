"use client";

import { edgeById, nodeById } from "kzkt/design/lookup";

import { useDesign } from "./design-provider";
import { ArrangePanel } from "./inspector/arrange-panel";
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
