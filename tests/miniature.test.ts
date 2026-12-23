import { buildStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildLayeredLayout } from "@/board/auto-layout";
import { buildMiniature, MINIATURE_BOX } from "@/board/miniature";

import { tree } from "./bench/designs";

import type { Miniature } from "@/board/miniature";
import type { Design, NodeInstance } from "kzkt/design/design";

const COMPONENTS = buildComponentRegistry();
const STARTERS = [...buildScenarioRegistry().values()]
  .filter((scenario) => scenario.starter !== undefined)
  .map(buildStarterDesign);

const service = (id: string, label: string): NodeInstance => ({
  id,
  componentId: "app-server",
  replicas: 1,
  label,
});

const placed = (nodes: NodeInstance[], positions: Record<string, { x: number; y: number }>) =>
  ({ title: "Placed", nodes, edges: [], layout: positions }) satisfies Design;

const getDrawnPoints = (miniature: Miniature) => [
  ...miniature.crests.map((crest) => crest.centre),
  ...miniature.edges.flatMap((edge) => edge.points),
];

const isInsideBox = (miniature: Miniature): boolean =>
  miniature.crests.every(
    ({ centre }) =>
      centre.x - miniature.crestRadius >= 0 &&
      centre.x + miniature.crestRadius <= MINIATURE_BOX.width &&
      centre.y - miniature.crestRadius >= 0 &&
      centre.y + miniature.crestRadius <= MINIATURE_BOX.height,
  ) &&
  miniature.edges.every((edge) =>
    edge.points.every(
      (point) =>
        point.x >= 0 &&
        point.x <= MINIATURE_BOX.width &&
        point.y >= 0 &&
        point.y <= MINIATURE_BOX.height,
    ),
  );

const getDrawnMiddle = (miniature: Miniature) => {
  const points = getDrawnPoints(miniature);
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);

  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
};

describe("a design's miniature", () => {
  it("has one shape, five to three, which every size scales", () => {
    expect(MINIATURE_BOX.width / MINIATURE_BOX.height).toBeCloseTo(5 / 3);
  });

  it.each(STARTERS.map((design) => [design.title, design] as const))(
    "fits %s inside the box, centred",
    (_title, design) => {
      const miniature = buildMiniature(design, COMPONENTS);
      const middle = getDrawnMiddle(miniature);

      expect(miniature.crests).toHaveLength(design.nodes.length);
      expect(miniature.edges).toHaveLength(design.edges.length);
      expect(isInsideBox(miniature)).toBe(true);
      expect(middle.x).toBeCloseTo(MINIATURE_BOX.width / 2);
      expect(middle.y).toBeCloseTo(MINIATURE_BOX.height / 2);
    },
  );

  it("joins each edge to the crests at its two ends", () => {
    const [design] = STARTERS;
    if (!design) throw new Error("the corpus has a starter");
    const miniature = buildMiniature(design, COMPONENTS);
    const centreOf = new Map(miniature.crests.map((crest) => [crest.nodeId, crest.centre]));

    design.edges.forEach((edge) => {
      const points = miniature.edges.find((each) => each.edgeId === edge.id)?.points ?? [];

      expect(points[0]).toEqual(centreOf.get(edge.from.nodeId));
      expect(points.at(-1)).toEqual(centreOf.get(edge.to.nodeId));
    });
  });

  it("names each node whose name has room", () => {
    const apart = placed([service("api", "Orders"), service("db", "Ledger")], {
      api: { x: 0, y: 0 },
      db: { x: 600, y: 0 },
    });

    expect(buildMiniature(apart, COMPONENTS).names.map((name) => name.lines)).toEqual([
      ["Orders"],
      ["Ledger"],
    ]);
  });

  it("names neither of two nodes whose names would touch, whatever their order", () => {
    const nodes = [
      service("api", "Order intake service"),
      service("db", "Order ledger service"),
      service("far", "Search"),
    ];
    const positions = { api: { x: 0, y: 0 }, db: { x: 120, y: 0 }, far: { x: 1200, y: 0 } };

    const forwards = buildMiniature(placed(nodes, positions), COMPONENTS);
    const backwards = buildMiniature(placed([...nodes].reverse(), positions), COMPONENTS);

    expect(forwards.names.map((name) => name.nodeId)).toEqual(["far"]);
    expect(backwards.names.map((name) => name.nodeId)).toEqual(["far"]);
  });

  it("draws nothing for an empty design", () => {
    const miniature = buildMiniature({ title: "Empty", nodes: [], edges: [] }, COMPONENTS);

    expect(miniature.crests).toEqual([]);
    expect(miniature.edges).toEqual([]);
    expect(miniature.names).toEqual([]);
  });

  it("centres one node", () => {
    const one = buildMiniature(
      placed([service("api", "Orders")], { api: { x: 500, y: -300 } }),
      COMPONENTS,
    );

    expect(one.crests[0]?.centre).toEqual({
      x: MINIATURE_BOX.width / 2,
      y: MINIATURE_BOX.height / 2,
    });
  });

  it("draws two nodes no farther apart than the first two of three in a row", () => {
    const nodes = [service("a", "A"), service("b", "B"), service("c", "C")];
    const getGap = (miniature: Miniature): number =>
      (miniature.crests[1]?.centre.x ?? 0) - (miniature.crests[0]?.centre.x ?? 0);
    const two = buildMiniature(
      placed(nodes.slice(0, 2), { a: { x: 0, y: 0 }, b: { x: 288, y: 0 } }),
      COMPONENTS,
    );
    const three = buildMiniature(
      placed(nodes, { a: { x: 0, y: 0 }, b: { x: 288, y: 0 }, c: { x: 576, y: 0 } }),
      COMPONENTS,
    );

    expect(getGap(two)).toBeCloseTo(getGap(three));
  });

  it("shows a design with no layout as the board does, in one row", () => {
    const unplaced = {
      title: "Unplaced",
      nodes: [service("a", "A"), service("b", "B")],
      edges: [],
    };
    const rows = new Set(buildMiniature(unplaced, COMPONENTS).crests.map(({ centre }) => centre.y));

    expect(rows.size).toBe(1);
  });

  it("fits a tree of 250, each node with its crest, smaller than a starter's", () => {
    const bare = tree(250);
    const { layout, routes } = buildLayeredLayout(bare);
    const large = buildMiniature({ ...bare, layout, ...(routes ? { routes } : {}) }, COMPONENTS);
    const [starter] = STARTERS;
    if (!starter) throw new Error("the corpus has a starter");

    expect(large.crests).toHaveLength(bare.nodes.length);
    expect(large.edges).toHaveLength(bare.edges.length);
    expect(isInsideBox(large)).toBe(true);
    expect(large.crestRadius).toBeLessThan(buildMiniature(starter, COMPONENTS).crestRadius);
    expect(large.names.length).toBeLessThan(bare.nodes.length);
  });
});
