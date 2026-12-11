import { describe, expect, it } from "vitest";

import { buildBalancedCoordinates } from "@/board/brandes-koepf";

import type { LayeredGraph } from "@/board/brandes-koepf";

/**
 * Brandes-Köpf, and mostly one property.
 *
 * The algorithm is intricate — four passes, a conflict-marking sweep, a
 * recursive compaction and two published errata — and the failure that matters
 * is always the same shape: two items closer than their separation allows,
 * which draws as an overlap. That is checkable on any input at all, so it is
 * asserted over generated graphs rather than over a fixture somebody chose.
 *
 * Everything else here is about STRAIGHTNESS, which is the reason the phase
 * exists: a chain of items aligned into one block gets one coordinate, so the
 * long edge it stands for is drawn as a line rather than a staircase.
 */

interface Chain {
  layers: string[][];
  edges: [string, string][];
}

const graphOf = (
  { layers, edges }: Chain,
  extent: (key: string) => number = () => 10,
): LayeredGraph => {
  const predecessors = new Map<string, string[]>();
  const successors = new Map<string, string[]>();

  edges.forEach(([from, to]) => {
    predecessors.set(to, [...(predecessors.get(to) ?? []), from]);
    successors.set(from, [...(successors.get(from) ?? []), to]);
  });

  return {
    columns: layers,
    predecessors,
    successors,
    isDummyNode: (key) => key.startsWith("b"),
    separation: (first, second) => (extent(first) + extent(second)) / 2 + 4,
  };
};

/** The worst violation of the separation constraint anywhere in the drawing. */
const worstOverlap = (graph: LayeredGraph, placed: ReadonlyMap<string, number>): number =>
  Math.max(
    0,
    ...graph.columns.flatMap((layer) =>
      layer.map((item, index) => {
        const previous = layer[index - 1];
        if (!previous) return 0;

        const apart = (placed.get(item) ?? 0) - (placed.get(previous) ?? 0);
        return graph.separation(previous, item) - apart;
      }),
    ),
  );

describe("separation", () => {
  it("holds on a plain chain", () => {
    const graph = graphOf({
      layers: [["a"], ["b"], ["c"]],
      edges: [
        ["a", "b"],
        ["b", "c"],
      ],
    });

    expect(worstOverlap(graph, buildBalancedCoordinates(graph))).toBe(0);
  });

  it("holds on a fan", () => {
    const graph = graphOf({
      layers: [["hub"], ["one", "two", "three", "four"]],
      edges: [
        ["hub", "one"],
        ["hub", "two"],
        ["hub", "three"],
        ["hub", "four"],
      ],
    });

    expect(worstOverlap(graph, buildBalancedCoordinates(graph))).toBe(0);
  });

  it("holds when the items are different sizes", () => {
    // The reason there is no separation constant. A bend reserves a line and a
    // node reserves a card, so an implementation that packed by a single delta
    // would overlap here and nowhere else.
    const graph = graphOf(
      {
        layers: [["a", "b0"], ["c", "b1"], ["d"]],
        edges: [
          ["a", "c"],
          ["b0", "b1"],
          ["c", "d"],
          ["b1", "d"],
        ],
      },
      (key) => (key.startsWith("b") ? 0 : 40),
    );

    expect(worstOverlap(graph, buildBalancedCoordinates(graph))).toBe(0);
  });

  it("holds on graphs nobody chose", () => {
    /*
     * The property, over a hundred generated layerings. A hand-written fixture
     * proves the case its author thought of; this is the one that catches a
     * compaction bug in a shape nobody would have written down — and the two
     * errata are both about compaction producing coordinates that look fine
     * until the classes stack a particular way.
     */
    const random = (seed: number) => {
      const state = { at: seed };
      return (bound: number) => {
        state.at = (state.at * 1103515245 + 12345) % 2147483648;
        return state.at % bound;
      };
    };

    Array.from({ length: 100 }, (_, seed) => seed).forEach((seed) => {
      const next = random(seed + 1);
      const layers = Array.from({ length: 2 + next(4) }, (_, depth) =>
        Array.from({ length: 1 + next(5) }, (_, index) => `n${String(depth)}_${String(index)}`),
      );

      const edges = layers.flatMap((layer, depth) => {
        const above = layers[depth - 1] ?? [];
        return layer.flatMap((item): [string, string][] => {
          const count = above.length === 0 ? 0 : next(3);
          return Array.from({ length: count }, () => {
            const from = above[next(above.length)];
            return from ? ([from, item] as [string, string]) : undefined;
          }).filter((edge): edge is [string, string] => edge !== undefined);
        });
      });

      const graph = graphOf({ layers, edges }, (key) => (Number(key.slice(-1)) % 2) * 30);
      expect(worstOverlap(graph, buildBalancedCoordinates(graph))).toBe(0);
    });
  });
});

describe("straightness", () => {
  it("gives a chain of bends one coordinate", () => {
    /*
     * The whole point of the phase. `b0 → b1 → b2` is one long edge crossing
     * three layers; aligned into a block it gets one coordinate, so the edge is
     * drawn as a line. Packing each layer on its own is what produced a
     * staircase, and it is what this replaced.
     */
    const graph = graphOf({
      layers: [
        ["a", "b0"],
        ["c", "b1"],
        ["d", "b2"],
      ],
      edges: [
        ["a", "c"],
        ["c", "d"],
        ["b0", "b1"],
        ["b1", "b2"],
      ],
    });
    const placed = buildBalancedCoordinates(graph);

    expect(placed.get("b1")).toBe(placed.get("b0"));
    expect(placed.get("b2")).toBe(placed.get("b0"));
  });

  it("straightens a chain of nodes too", () => {
    const graph = graphOf({
      layers: [["a"], ["b"], ["c"]],
      edges: [
        ["a", "b"],
        ["b", "c"],
      ],
    });
    const placed = buildBalancedCoordinates(graph);

    expect(placed.get("b")).toBe(placed.get("a"));
    expect(placed.get("c")).toBe(placed.get("a"));
  });

  it("centres a fan on what caused it", () => {
    // Four passes averaged is what produces this; a single pass compacts hard
    // against one end and puts the hub level with its first child.
    const graph = graphOf({
      layers: [["hub"], ["one", "two", "three"]],
      edges: [
        ["hub", "one"],
        ["hub", "two"],
        ["hub", "three"],
      ],
    });
    const placed = buildBalancedCoordinates(graph);

    expect(placed.get("hub")).toBe(placed.get("two"));
  });
});

describe("determinism", () => {
  it("gives the same answer twice", () => {
    // The result goes into a document, so it has to be a function of its input
    // and nothing else — no iteration to convergence, no map ordering.
    const chain: Chain = {
      layers: [
        ["a", "b0"],
        ["c", "b1"],
        ["d", "e"],
      ],
      edges: [
        ["a", "c"],
        ["b0", "b1"],
        ["c", "d"],
        ["b1", "e"],
      ],
    };

    expect([...buildBalancedCoordinates(graphOf(chain))]).toEqual([
      ...buildBalancedCoordinates(graphOf(chain)),
    ]);
  });

  it("says nothing about nothing", () => {
    expect(buildBalancedCoordinates(graphOf({ layers: [], edges: [] })).size).toBe(0);
  });
});
