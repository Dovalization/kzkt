"use client";

import { useStore } from "zustand";

import { loadComponentRegistry } from "@/lib/registry";

import { EdgePanel } from "./inspector/edge-panel";
import { NodePanel } from "./inspector/node-panel";
import { useInteraction } from "./interaction-provider";
import { useSceneStore } from "./scene-provider";
import { useSolution } from "./solution-provider";

/**
 * Selection-driven, never node-driven, and never a modal — a popup over the
 * canvas is disqualifying in a simulator, because the reason to touch a
 * parameter is to watch what it does to everything else.
 *
 * Edges get a panel of their own rather than an afterthought behind nodes. The
 * failure model lives on edges — fan-out, timeouts, retries, circuit breakers
 * are all edge properties — and a tool that makes them harder to reach than a
 * replica count has quietly decided they matter less.
 */
const REGISTRY = loadComponentRegistry();

export function Inspector() {
  const store = useSceneStore();
  const scene = useStore(store, (state) => state.scene);
  const selection = useInteraction((state) => state.selection);
  const solution = useSolution();

  const [edgeId] = [...selection.edges];
  const edge = edgeId ? scene.edges.find((each) => each.id === edgeId) : undefined;
  if (edge) return <EdgePanel edge={edge} state={solution.edges[edge.id]} />;

  const [nodeId] = [...selection.nodes];
  const node = nodeId ? scene.nodes.find((each) => each.id === nodeId) : undefined;
  const component = node ? REGISTRY.get(node.component) : undefined;
  if (node && component) {
    return <NodePanel node={node} component={component} state={solution.nodes[node.id]} />;
  }

  return (
    <div className="p-4">
      <p className="text-[13px] tracking-wide text-muted-foreground">Nothing selected</p>
    </div>
  );
}
