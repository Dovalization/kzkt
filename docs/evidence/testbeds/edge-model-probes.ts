// The ten probes behind `scope-edge-model.md` §2. Each prints what the board does; nothing asserts.
//
//   pnpm exec tsx docs/evidence/testbeds/edge-model-probes.ts
//
// Phase 52 (ADR-039) closed P1 to P6 and P8 to P10; the headings still name the defect each
// probe was written for, so a reader can see what changed. P7 is the stub nesting's price and
// stays: E5 in PLACEMENT.md states it. P8 draws the bend the user placed and no spur; the
// waypoint stays in the document, as decided.
//
// Pure functions only — the same ones the gestures call — so a probe reproduces a release
// without a pointer. P1 alignedSlots against a pin; P2 preview vs release source side;
// P3 re-point onto a face; P4 reverseEdge; P5 a carried pair; P6 a splice; P7 a neighbour
// joining a side; P8 re-fixing a side over a bend; P9 two pins on one port; P10 the far end
// in a re-point preview.
import { applyCommand, applyCommands } from "kzkt/design/commands";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { withPendingEnd, PENDING_EDGE } from "@/board/edge-preview";
import { buildEdgePath } from "@/board/edge-geometry";
import { buildAlignedOffsets } from "@/board/side-geometry";
import { resolvePositions } from "@/board/layout";
import { planNodeMove, buildMoveDesign } from "@/board/interaction/drag-nodes";
import { planConnect } from "@/board/interaction/connect-edge";
import { getRouteAfterRelease } from "@/board/release-route";
import { planSpliceNode } from "@/board/interaction/place-node";
import { getFlowThrough } from "@/board/edge-geometry";
import { components } from "@/components/canvas/registry";
import type { Design } from "kzkt/design/design";

const lookup = (d: Design) => {
  const pos = resolvePositions(d);
  return (id: string) => {
    const at = pos.get(id);
    const n = d.nodes.find((x) => x.id === id);
    return at && n ? { position: at, component: components.get(n.componentId) } : undefined;
  };
};
const attachments = (d: Design) => resolveEdgeAttachments(d, lookup(d));
const node = (id: string) => ({ id, componentId: "app-server", replicas: 1 });
const edge = (id: string, from: string, to: string) => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync" as const,
  fanout: 1,
});
const base = (over: Partial<Design>): Design => ({
  title: "probe",
  nodes: [],
  edges: [],
  ...over,
});
const sides = (d: Design, id: string) => {
  const a = attachments(d).get(id)!;
  return `${a.fromSide}(${a.from.x},${a.from.y}) -> ${a.toSide}(${a.to.x},${a.to.y})`;
};

console.log("\n== P1. alignedSlots: a pin against free neighbours ==");
// span of a 120-tall card inset 24: [-36, 36], 5 ports at -24..24 (reach 2)
const span = { low: -48, high: 48 };
for (const wanted of [
  [-30, 0, 30],
  [-10, 0, 10],
  [0, 10, 20],
  [10, 20, 30],
]) {
  const pinnedMiddle = [undefined, 0, undefined]; // middle claim pinned to port index 0 (centre)
  const free = buildAlignedOffsets(span, wanted);
  const withPin = buildAlignedOffsets(span, wanted, pinnedMiddle);
  console.log(
    `wanted ${JSON.stringify(wanted)} free -> ${JSON.stringify(free)} | pin centre -> ${JSON.stringify(withPin)} | pin honoured: ${withPin[1] === 0}`,
  );
}

console.log("\n== P2. preview vs release: new edge pulled from a NON-facing side ==");
{
  const d = base({
    nodes: [node("a"), node("b")],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } },
  });
  // Pull from a's TOP dot, drop on b's face.
  const pending = withPendingEnd(d, components, {
    edgeId: undefined,
    end: "to",
    pinnedEnd: { node: "a", port: "http" },
    onto: { node: "b", side: "left" },
  });
  const previewed = attachments(pending).get(PENDING_EDGE)!;
  const connection = {
    edgeId: "n1",
    from: { node: "a", port: "http" },
    to: { node: "b", port: undefined, side: "left" as const, slot: undefined },
    source: undefined,
    target: undefined,
  };
  const landed = applyCommands(d, planConnect(connection, d, components), "x").design;
  console.log(
    `preview leaves by ${previewed.fromSide}; release leaves by ${attachments(landed).get("n1")!.fromSide}`,
  );
}

console.log("\n== P3. re-point an end onto another card's FACE: old side/slot/via survive? ==");
{
  const d = base({
    nodes: [node("a"), node("b"), node("c")],
    edges: [edge("e", "a", "b")],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, c: { x: 0, y: -400 } },
    routes: {
      e: {
        from: { side: "right" },
        to: { side: "left", slot: 0 },
        waypoints: [{ x: 200, y: 100 }],
      },
    },
  });
  // finishEdgeEnd on a face: patchEdge, then the route routeAfterRelease decides.
  const patched = applyCommand(d, {
    op: "patchEdge",
    edgeId: "e",
    patch: { to: { nodeId: "c" } },
  }).design;
  const route = getRouteAfterRelease(d, components, {
    edge: patched.edges[0]!,
    end: "to",
    onto: {},
  });
  const after = route
    ? applyCommand(patched, { op: "setEdgeRoute", edgeId: "e", route }).design
    : patched;
  console.log(`route after re-point to c (below a): ${JSON.stringify(after.routes?.e)}`);
  console.log(`drawn: ${sides(after, "e")}`);
}

console.log("\n== P4. reverseEdge keeps the route ==");
{
  const d = base({
    nodes: [node("a"), node("b")],
    edges: [edge("e", "a", "b")],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } },
    routes: { e: { from: { side: "right", slot: 0 }, to: { side: "left", slot: 4 } } },
  });
  const r = applyCommand(d, { op: "reverseEdge", edgeId: "e" }).design;
  console.log(
    `before: ${sides(d, "e")}\nafter : ${sides(r, "e")}  route=${JSON.stringify(r.routes?.e)}`,
  );
}

console.log("\n== P5. carrying BOTH cards of an edge drops its bend and sides ==");
{
  const d = base({
    nodes: [node("a"), node("b"), node("c")],
    edges: [edge("e", "a", "b")],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, c: { x: 200, y: 0 } },
    routes: { e: { from: { side: "top" }, to: { side: "top" }, waypoints: [{ x: 200, y: 200 }] } },
  });
  const landing = new Map([
    ["a", { x: 0, y: 480 }],
    ["b", { x: 400, y: 480 }],
  ]);
  const cmds = planNodeMove(buildMoveDesign(d), landing, 24, components);
  const moved = applyCommands(d, cmds, "move").design;
  console.log(
    `commands: ${cmds.map((c) => c.op).join(", ")}\nroute after: ${JSON.stringify(moved.routes?.e)}\nbefore ${sides(d, "e")}\nafter  ${sides(moved, "e")}`,
  );
}

console.log("\n== P6. splice keeps the split edge's via and overwrites the far end's pin ==");
{
  const d = base({
    nodes: [node("a"), node("b")],
    edges: [edge("e", "a", "b")],
    layout: { a: { x: 0, y: 0 }, b: { x: 600, y: 0 } },
    routes: {
      e: {
        from: { side: "right", slot: 1 },
        to: { side: "left", slot: 3 },
        waypoints: [{ x: 300, y: 120 }],
      },
    },
  });
  const path = buildEdgePath(
    attachments(d).get("e")!.from,
    attachments(d).get("e")!.to,
    attachments(d).get("e"),
  );
  const through = getFlowThrough(path, { x: 300, y: 0 });
  const cmds = planSpliceNode({
    component: components.get("app-server")!,
    nodeId: "n",
    edgeId: "e",
    onwardId: "e2",
    edge: d.edges[0]!,
    design: d,
    components,
    at: { x: 300, y: 0 },
    step: 24,
    through,
  });
  const s = applyCommands(d, cmds, "splice").design;
  console.log(
    `e  route: ${JSON.stringify(s.routes?.e)}\ne2 route: ${JSON.stringify(s.routes?.e2)}`,
  );
}

console.log("\n== P7. an untouched edge's corner moves when a neighbour joins its side ==");
{
  const d = base({
    nodes: [node("a"), node("b"), node("c")],
    edges: [edge("e1", "a", "b")],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 120 }, c: { x: 400, y: -240 } },
    routes: { e1: { from: { side: "right" }, to: { side: "left" } } },
  });
  const before = attachments(d).get("e1")!;
  const d2 = {
    ...d,
    edges: [...d.edges, edge("e2", "a", "c")],
    routes: {
      ...d.routes,
      e2: { from: { side: "right" as const }, to: { side: "left" as const } },
    },
  };
  const after = attachments(d2).get("e1")!;
  console.log(
    `e1 stub before ${before.fromStub} via ${JSON.stringify(before.bends)}\ne1 stub after  ${after.fromStub} via ${JSON.stringify(after.bends)}`,
  );
}

console.log("\n== P8. fixEdgeSide keeps a stale via when the side changes ==");
{
  const d = base({
    nodes: [node("a"), node("b")],
    edges: [edge("e", "a", "b")],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 } },
    routes: {
      e: { from: { side: "right" }, to: { side: "left" }, waypoints: [{ x: 200, y: 150 }] },
    },
  });
  const route = getRouteAfterRelease(d, components, {
    edge: d.edges[0]!,
    end: "to",
    onto: { side: "top", slot: 2 },
  })!;
  const after = applyCommand(d, { op: "setEdgeRoute", edgeId: "e", route }).design;
  console.log(
    `route: ${JSON.stringify(after.routes?.e)}  drawn via: ${JSON.stringify(attachments(after).get("e")!.bends)}`,
  );
}

console.log("\n== P9. two edges pinned to the SAME port (drop on an occupied dot) ==");
{
  const d = base({
    nodes: [node("a"), node("b"), node("c")],
    edges: [edge("e1", "a", "b"), edge("e2", "a", "c")],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 100 }, c: { x: 400, y: -100 } },
    routes: {
      e1: { from: { side: "right", slot: 2 }, to: { side: "left" } },
      e2: { from: { side: "right", slot: 2 }, to: { side: "left" } },
    },
  });
  console.log(`e1 ${sides(d, "e1")}\ne2 ${sides(d, "e2")}`);
}

console.log("\n== P10. re-pointing an end: does the PREVIEW move the far end's pinned port? ==");
{
  const d = base({
    nodes: [node("a"), node("b"), node("c")],
    edges: [edge("e", "a", "b")],
    layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, c: { x: 400, y: -300 } },
    routes: { e: { from: { side: "right", slot: 0 }, to: { side: "left" } } },
  });
  const doc = attachments(d).get("e")!;
  const pending = withPendingEnd(d, components, {
    edgeId: "e",
    end: "to",
    pinnedEnd: { node: "a", port: undefined },
    onto: { node: "c", side: "left" },
  });
  const pre = attachments(pending).get("e")!;
  console.log(
    `document from-end at (${doc.from.x},${doc.from.y}); preview from-end at (${pre.from.x},${pre.from.y}); preview route=${JSON.stringify(pending.routes?.e)}`,
  );
}
