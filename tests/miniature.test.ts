import { getNodeDisplayName } from "kzkt/design/display-name";
import { buildStarterDesign } from "kzkt/design/new-design";
import { importTraces } from "kzkt/design/otel-import/import-traces";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { buildLayeredLayout } from "@/board/auto-layout";
import {
  buildMiniature,
  MINIATURE_BOX,
  MINIATURE_CREST_RADIUS,
  MINIATURE_MIN_CLEARANCE,
} from "@/board/miniature";

import { tree } from "./bench/designs";

import type { Miniature } from "@/board/miniature";
import type { Design, NodeInstance } from "kzkt/design/design";

const COMPONENTS = buildComponentRegistry();
const STARTERS = [...buildScenarioRegistry().values()]
  .filter((scenario) => scenario.starter !== undefined)
  .map(buildStarterDesign);
const [FIRST_STARTER] = STARTERS;
if (!FIRST_STARTER) throw new Error("the corpus has a starter");

const REGION = {
  width: MINIATURE_BOX.width - MINIATURE_MIN_CLEARANCE.side * 2,
  height: MINIATURE_BOX.height - MINIATURE_MIN_CLEARANCE.top - MINIATURE_MIN_CLEARANCE.bottom,
};
/** The nodes of the demo trace that the preview named while it cut long names in the middle. */
const NAMED_WHEN_CUT = [
  "Client",
  "accounting",
  "astronomy-db",
  "currency",
  "flagd",
  "frontend-proxy",
  "frontend-web",
  "load-generator",
  "orders",
  "payment",
  "telemetry-docs",
  "valkey-cart",
];
const LARGEST_CREST_RADIUS = Math.max(...Object.values(MINIATURE_CREST_RADIUS));

const service = (id: string, label: string): NodeInstance => ({
  id,
  componentId: "app-server",
  replicas: 1,
  label,
});

const placed = (nodes: NodeInstance[], positions: NonNullable<Design["layout"]>) =>
  ({ title: "Placed", nodes, edges: [], layout: positions }) satisfies Design;

const getDrawnBounds = (miniature: Miniature) => {
  const points = [
    ...miniature.crests.map((crest) => crest.centre),
    ...miniature.edges.flatMap((edge) => edge.points),
  ];
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);

  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
};

const isInsideBox = (miniature: Miniature): boolean => {
  const radius = LARGEST_CREST_RADIUS * miniature.markShare;
  const bounds = getDrawnBounds(miniature);

  return (
    bounds.minX - radius >= 0 &&
    bounds.maxX + radius <= MINIATURE_BOX.width &&
    bounds.minY - radius >= 0 &&
    bounds.maxY + radius <= MINIATURE_BOX.height
  );
};

const sortByNode = (names: Miniature["names"]): Miniature["names"] =>
  [...names].sort((left, right) => left.nodeId.localeCompare(right.nodeId));

const getNamedNodeIds = (miniature: Miniature): string[] =>
  miniature.names.map((name) => name.nodeId).sort();

describe("a design's miniature", () => {
  it("has one shape, five to three, which every size scales", () => {
    expect(MINIATURE_BOX.width / MINIATURE_BOX.height).toBeCloseTo(5 / 3);
  });

  it.each(STARTERS.map((design) => [design.title, design] as const))(
    "fits %s to its margin of one crest and its name, centred across",
    (_title, design) => {
      const miniature = buildMiniature(design, COMPONENTS);
      const bounds = getDrawnBounds(miniature);
      const widthShare = (bounds.maxX - bounds.minX) / REGION.width;
      const heightShare = (bounds.maxY - bounds.minY) / REGION.height;

      expect(miniature.crests).toHaveLength(design.nodes.length);
      expect(miniature.edges).toHaveLength(design.edges.length);
      expect(isInsideBox(miniature)).toBe(true);
      expect(Math.max(widthShare, heightShare)).toBeCloseTo(1);
      expect((bounds.minX + bounds.maxX) / 2).toBeCloseTo(MINIATURE_BOX.width / 2);
    },
  );

  it("joins each edge to the crests at its two ends", () => {
    const miniature = buildMiniature(FIRST_STARTER, COMPONENTS);
    const centreOf = new Map(miniature.crests.map((crest) => [crest.nodeId, crest.centre]));

    FIRST_STARTER.edges.forEach((edge) => {
      const points = miniature.edges.find((each) => each.edgeId === edge.id)?.points ?? [];

      expect(points[0]).toEqual(centreOf.get(edge.from.nodeId));
      expect(points.at(-1)).toEqual(centreOf.get(edge.to.nodeId));
    });
  });

  it("puts a name below its crest when there is room", () => {
    const apart = placed([service("api", "Orders"), service("db", "Ledger")], {
      api: { x: 0, y: 0 },
      db: { x: 600, y: 0 },
    });
    const miniature = buildMiniature(apart, COMPONENTS);
    const crestOf = new Map(miniature.crests.map((crest) => [crest.nodeId, crest.centre]));

    expect(miniature.names.map((name) => name.lines)).toEqual([["Orders"], ["Ledger"]]);
    miniature.names.forEach((name) => {
      expect(name.textAnchor).toBe("middle");
      expect(name.anchor.y).toBeGreaterThan(crestOf.get(name.nodeId)?.y ?? Infinity);
    });
  });

  it("puts a name beside its crest when the place below is taken, whatever the order of the nodes", () => {
    const nodes = [
      service("api", "Order intake service"),
      service("db", "Order ledger service"),
      service("far", "Search"),
    ];
    const positions = { api: { x: 0, y: 0 }, db: { x: 120, y: 0 }, far: { x: 1200, y: 0 } };
    const forwards = buildMiniature(placed(nodes, positions), COMPONENTS);
    const backwards = buildMiniature(placed([...nodes].reverse(), positions), COMPONENTS);

    expect(getNamedNodeIds(forwards)).toEqual(["api", "db", "far"]);
    const besideName = forwards.names.find((name) => name.nodeId === "db");
    const besideCrest = forwards.crests.find((crest) => crest.nodeId === "db");
    expect(besideName?.textAnchor).toBe("start");
    expect(besideName?.anchor.x).toBeGreaterThan(besideCrest?.centre.x ?? Infinity);
    expect(sortByNode(backwards.names)).toEqual(sortByNode(forwards.names));
  });

  const buildCrowd = (spacing: number): Design =>
    placed(
      ["north", "west", "centre", "east", "south"].map((id) => service(id, `The ${id} service`)),
      {
        north: { x: spacing, y: spacing },
        west: { x: 0, y: 0 },
        centre: { x: spacing, y: 0 },
        east: { x: spacing * 2, y: 0 },
        south: { x: spacing, y: -spacing },
      },
    );

  it("cuts a name on one line where no place holds it whole", () => {
    const centre = buildMiniature(buildCrowd(100), COMPONENTS).names.find(
      (name) => name.nodeId === "centre",
    );

    expect(centre?.lines).toEqual([expect.stringContaining("…")]);
  });

  it("leaves out a name with no free place round its crest", () => {
    expect(getNamedNodeIds(buildMiniature(buildCrowd(20), COMPONENTS))).not.toContain("centre");
  });

  it.each([
    ["frontend-proxy", ["frontend-", "proxy"]],
    ["fraud-detection", ["fraud-", "detection"]],
    ["valkey-cart", ["valkey-", "cart"]],
    ["recommendation", ["recommendation"]],
  ])("writes the whole of %s", (label, lines) => {
    const alone = placed([service("api", label)], { api: { x: 0, y: 0 } });

    expect(buildMiniature(alone, COMPONENTS).names.map((name) => name.lines)).toEqual([lines]);
  });

  // A way of writing a name that needs more room must not cost a node the name that it had.
  it("names each node of the demo trace that a drawing which cut each long name did", () => {
    const trace = gunzipSync(readFileSync("tests/journeys/fixtures/otel-demo-traces.jsonl.gz"));
    const ids = { next: 0 };
    const { design } = importTraces(
      () => {
        ids.next += 1;
        return `id${String(ids.next)}`;
      },
      trace.toString("utf8"),
      COMPONENTS,
    );
    const { layout, routes } = buildLayeredLayout(design);
    const named = getNamedNodeIds(buildMiniature({ ...design, layout, routes }, COMPONENTS)).map(
      (id) => getNodeDisplayName(id, design, COMPONENTS),
    );

    expect(named).toEqual(expect.arrayContaining(NAMED_WHEN_CUT));
  });

  it("draws nothing for an empty design", () => {
    const miniature = buildMiniature({ title: "Empty", nodes: [], edges: [] }, COMPONENTS);

    expect(miniature.crests).toEqual([]);
    expect(miniature.edges).toEqual([]);
    expect(miniature.names).toEqual([]);
  });

  it("centres one node across", () => {
    const one = buildMiniature(
      placed([service("api", "Orders")], { api: { x: 500, y: -300 } }),
      COMPONENTS,
    );

    expect(one.crests[0]?.centre.x).toBeCloseTo(MINIATURE_BOX.width / 2);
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

    expect(large.crests).toHaveLength(bare.nodes.length);
    expect(large.edges).toHaveLength(bare.edges.length);
    expect(isInsideBox(large)).toBe(true);
    expect(large.markShare).toBeLessThan(buildMiniature(FIRST_STARTER, COMPONENTS).markShare);
    expect(large.names.length).toBeLessThan(bare.nodes.length);
  });
});
