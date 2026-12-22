"use client";

import { getEdge, getNode } from "kzkt/design/lookup";

import { useDesign } from "./design-provider";
import { ArrangePanel } from "./inspector/arrange-panel";
import { ComponentPanel } from "./inspector/component-panel";
import { EdgePanel } from "./inspector/edge-panel";
import { GroupPanel } from "./inspector/group-panel";
import { NodePanel } from "./inspector/node-panel";
import { toSelectionSubject } from "./inspector-subject";
import { useInteraction } from "./interaction-provider";
import { components } from "./registry";
import { useSolution } from "./solution-provider";

/**
 * Selection-driven, never node-driven, and never a modal.
 *
 * It also describes what is not there yet: while the palette is open, it states what the highlighted
 * catalogue entry IS. That branch wins, because the palette is a dialog over everything.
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
      (state.gesture.kind === "placement" ? state.gesture.component : undefined),
  );
  const solution = useSolution();

  const subject = toSelectionSubject(selection);

  // Narrower than the whole design: each only re-renders when the selected
  // node or edge itself changes, not on every edit anywhere in the document.
  // Both selectors run unconditionally, ahead of the early returns below —
  // hooks cannot be called conditionally.
  const edgeId = subject?.kind === "edge" ? subject.id : undefined;
  const edge = useDesign((state) => (edgeId ? getEdge(state.design, edgeId) : undefined));

  const nodeId = subject?.kind === "node" ? subject.id : undefined;
  const node = useDesign((state) => (nodeId ? getNode(state.design, nodeId) : undefined));

  const groupId = subject?.kind === "group" ? subject.id : undefined;
  const group = useDesign((state) =>
    groupId ? state.design.groups?.find((each) => each.id === groupId) : undefined,
  );

  /*
   * The palette wins while it is open, and it is a dialog over everything, so
   * describing the selection behind it would be describing something the user
   * cannot see. It clears when the palette closes and the selection is back.
   */
  const previewed = previewedComponent ? components.get(previewedComponent) : undefined;
  if (previewed) return <ComponentPanel key={previewed.id} component={previewed} place="palette" />;

  // Several nodes have no shared numbers to report, so the panel answers the
  // one question a SET can answer — where they sit.
  if (subject?.kind === "nodes") return <ArrangePanel />;

  if (edge) return <EdgePanel edge={edge} state={solution.edges[edge.id]} />;

  if (group) return <GroupPanel key={group.id} group={group} />;

  const component = node ? components.get(node.componentId) : undefined;
  if (node && component) {
    // Keyed, so switching nodes remounts rather than re-renders: the blast
    // radius holds a computed answer in local state, and an answer about the
    // node you were just looking at is worse than no answer at all.
    return (
      <NodePanel key={node.id} node={node} component={component} state={solution.nodes[node.id]} />
    );
  }

  return null;
}
