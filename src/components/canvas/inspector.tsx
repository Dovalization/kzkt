"use client";

import { CLIENT_REGISTRY as REGISTRY } from "@/registry/loader";

import { useDesign } from "./design-provider";
import { DesignDiff } from "./inspector/design-diff";
import { EdgePanel } from "./inspector/edge-panel";
import { GroupPanel } from "./inspector/group-panel";
import { NodePanel } from "./inspector/node-panel";
import { TrafficSweep } from "./inspector/traffic-sweep";
import { useInteraction } from "./interaction-provider";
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
 */
export function Inspector() {
  const selection = useInteraction((state) => state.selection);
  const solution = useSolution();

  // Narrower than the whole design: each only re-renders when the selected
  // node or edge itself changes, not on every edit anywhere in the document.
  // Both selectors run unconditionally, ahead of the early returns below —
  // hooks cannot be called conditionally.
  const [edgeId] = [...selection.edges];
  const edge = useDesign((state) =>
    edgeId ? state.design.edges.find((each) => each.id === edgeId) : undefined,
  );

  const [nodeId] = [...selection.nodes];
  const node = useDesign((state) =>
    nodeId ? state.design.nodes.find((each) => each.id === nodeId) : undefined,
  );

  const [groupId] = [...selection.groups];
  const group = useDesign((state) =>
    groupId ? state.design.groups?.find((each) => each.id === groupId) : undefined,
  );

  if (edge) return <EdgePanel edge={edge} state={solution.edges[edge.id]} />;

  if (group) return <GroupPanel key={group.id} group={group} />;

  const component = node ? REGISTRY.get(node.component) : undefined;
  if (node && component) {
    // Keyed, so switching nodes remounts rather than re-renders: the blast
    // radius holds a computed answer in local state, and an answer about the
    // node you were just looking at is worse than no answer at all.
    return (
      <NodePanel key={node.id} node={node} component={component} state={solution.nodes[node.id]} />
    );
  }

  // Renders nothing unless a timeline point is pinned.
  return (
    <div className="flex flex-col">
      <DesignDiff />
      <TrafficSweep />
    </div>
  );
}
