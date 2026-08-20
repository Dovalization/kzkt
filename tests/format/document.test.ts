import { describe, expect, it } from "vitest";

import { canonicalDesignForm, canonicalJson } from "@/design/canonical-form";
import { Edge, NodeInstance } from "@/design/design";
import {
  DESIGN_FILE,
  fromDesignDocument,
  fromWorkloadDocument,
  toDesignDocument,
  toLayoutDocument,
  toWorkloadDocument,
} from "@/design/format/document";
import { FormatError } from "@/design/format/errors";
import { createScenarioSeedDesign, createSeedDesign } from "@/design/new-design";
import { loadScenarioRegistry } from "@/registry/loader";

import type { Design } from "@/design/design";
import type { WorkloadSpec } from "@/simulation/workload";

/**
 * `Design` ↔ `DesignDocument`, which is the half of the file format that has
 * nothing to do with YAML. `docs/FORMAT.md` is what these assert against.
 *
 * **The round trip is identity in the sense this project already defines
 * identity, which is `canonicalDesignForm`.** `docs/MILESTONE-19.md` asks for
 * `fromDocument(toDocument(d))` to deep-equal `d`, and that is not quite
 * available: `nodes` is an ARRAY in memory and a MAP on disk, so the order the
 * caller happened to build the array in cannot survive a key-sorted mapping.
 * The canonical form already sorts id-bearing arrays for exactly that reason —
 * order there is not semantic — so comparing canonical forms is the honest
 * statement of the same property, and it is strictly stronger in one direction:
 * it also proves the document does not depend on input order, which a
 * deep-equal over an already-sorted fixture would not have caught.
 *
 * Layout is compared separately, since the canonical form excludes it.
 */

/** Every design the corpus can produce, plus one built to use every field. */
const corpusDesigns = (): { name: string; design: Design }[] => [
  { name: "a seed design", design: createSeedDesign(() => "seed-node") },
  ...[...loadScenarioRegistry().values()].map((scenario) => ({
    name: `the ${scenario.id} starter`,
    design: createScenarioSeedDesign(scenario),
  })),
  { name: "the maximal design", design: MAXIMAL },
];

/**
 * One design that states every optional field, because the corpus does not.
 *
 * A round trip over three scenario starters proves very little about
 * `circuitBreaker`, `provenance` or a `bySegment` fanout — none of them appear
 * there. `states every field the schema declares` below is what stops this
 * rotting into a fixture that quietly covers less than it claims.
 */
const MAXIMAL: Design = {
  schema: "sdc/design@1",
  meta: { title: "Maximal", author: "the corpus", license: "CC0", tags: ["b", "a"] },
  title: "Every field at once",
  scenarioId: "checkout.fan-out",
  nodes: [
    {
      id: "zeta",
      component: "compute.app_server",
      label: "API",
      replicas: 3,
      // Deliberately not alphabetical, so the sort has something to do.
      params: { serviceTimeMs: 40, rpsPerReplica: 800, autoscale: true, note: "hot path" },
      provenance: { rpsPerReplica: { source: "derived" }, serviceTimeMs: { source: "measured" } },
      owners: ["payments", "platform"],
    },
    { id: "alpha", component: "traffic.client", replicas: 1 },
  ],
  edges: [
    {
      id: "e1",
      from: { node: "alpha", port: "out" },
      to: { node: "zeta", port: "in" },
      mode: "async",
      awaited: true,
      carries: ["write", "read"],
      fanout: { bySegment: { write: 150, read: 1 }, default: 1 },
      share: 0.5,
      timeoutMs: { bySegment: { read: 200 } },
      retry: {
        bySegment: { write: { attempts: 2, backoff: "exponential", jitter: true, budget: 0.1 } },
        default: { attempts: 1 },
      },
      circuitBreaker: { errorThreshold: 0.5, openMs: 5000, halfOpenProbes: 3, openFraction: 0.2 },
      fallback: "stale_cache",
      label: "checkout → api",
      provenance: { fanout: { source: "measured" } },
    },
  ],
  groups: [
    { id: "g1", label: "Payments", tags: ["ownership", "trust_zone"], children: ["zeta"] },
    { id: "g0", label: "Edge", tags: [], children: ["alpha"], parent: "g1" },
  ],
  layout: {
    zeta: { x: 10, y: 20, layer: 2, collapsed: true, gridCell: "b2" },
    alpha: { x: 0, y: 0 },
  },
};

const MAXIMAL_WORKLOAD: WorkloadSpec = {
  rps: 2000,
  segments: [
    { id: "write", label: "Writes", source: "alpha", rate: { share: 0.2 }, kind: "write" },
    {
      id: "read",
      label: "Reads",
      source: "alpha",
      rate: { rps: 50 },
      kind: "read",
      payloadBytes: 2048,
      color: "#0ff",
    },
  ],
  profiles: [
    {
      id: "peak",
      label: "Black Friday",
      rps: 20_000,
      segments: [{ id: "write", rate: { share: 0.4 } }],
    },
  ],
};

const roundTripped = (design: Design): Design =>
  fromDesignDocument(toDesignDocument(design), toLayoutDocument(design));

describe("a design becomes a document and comes back", () => {
  corpusDesigns().forEach(({ name, design }) => {
    it(`is identity for ${name}`, () => {
      expect(canonicalDesignForm(roundTripped(design))).toBe(canonicalDesignForm(design));
    });

    it(`carries ${name}'s layout across unchanged`, () => {
      expect(roundTripped(design).layout).toEqual(design.layout);
    });

    /**
     * The property that actually matters for files: write, read, write again,
     * and the bytes are the same. Deep equality is available here where it is
     * not for the design, because a document has no arrays keyed by id to lose
     * the order of.
     */
    it(`makes ${name}'s document a fixed point`, () => {
      const document = toDesignDocument(design);
      expect(toDesignDocument(fromDesignDocument(document, toLayoutDocument(design)))).toEqual(
        document,
      );
    });
  });

  it("states every field the schema declares, so the maximal design cannot rot", () => {
    const document = toDesignDocument(MAXIMAL);
    const edge = Object.values(document.edges)[0];
    const node = document.nodes["zeta"];

    expect(Object.keys(edge ?? {}).sort()).toEqual(
      Object.keys(Edge.shape)
        .filter((key) => key !== "id")
        .sort(),
    );
    expect(Object.keys(node ?? {}).sort()).toEqual(
      Object.keys(NodeInstance.shape)
        .filter((key) => key !== "id")
        .sort(),
    );
  });
});

describe("the document's shape", () => {
  const document = toDesignDocument(MAXIMAL);

  it("files nodes and edges under their ids, without repeating them", () => {
    expect(Object.keys(document.nodes)).toEqual(["alpha", "zeta"]);
    expect(document.nodes["alpha"]).not.toHaveProperty("id");
    expect(document.edges["e1"]).not.toHaveProperty("id");
    expect(document.groups?.["g0"]).not.toHaveProperty("id");
  });

  it("has no id of its own — a design is identified by where it lives", () => {
    expect(document).not.toHaveProperty("id");
  });

  it("writes declared keys in declaration order, not alphabetically", () => {
    expect(Object.keys(document)).toEqual([
      "schema",
      "meta",
      "title",
      "scenarioId",
      "nodes",
      "edges",
      "groups",
    ]);
    // Alphabetical would put `carries` above `fanout` above `from`, which is
    // the ordering `docs/FORMAT.md` §4.2 exists to rule out.
    expect(Object.keys(document.edges["e1"] ?? {}).slice(0, 4)).toEqual([
      "from",
      "to",
      "mode",
      "awaited",
    ]);
  });

  it("writes data keys in code-unit order, wherever the keys are data", () => {
    expect(Object.keys(document.nodes["zeta"]?.params ?? {})).toEqual([
      "autoscale",
      "note",
      "rpsPerReplica",
      "serviceTimeMs",
    ]);

    const fanout = document.edges["e1"]?.fanout;
    expect(Object.keys(typeof fanout === "object" ? fanout.bySegment : {})).toEqual([
      "read",
      "write",
    ]);
  });

  it("keeps string arrays in the order they were authored", () => {
    // `carries` and `tags` have no key to sort on, and their order may mean
    // something — `canonicalise` leaves them alone for the same reason.
    expect(document.edges["e1"]?.carries).toEqual(["write", "read"]);
    expect(document.groups?.["g1"]?.tags).toEqual(["ownership", "trust_zone"]);
  });

  it("leaves an absent param absent rather than writing an empty map", () => {
    // Invariant 3 is what makes two branches touching different params of one
    // node produce disjoint diffs, which is what makes git merge work.
    expect(document.nodes["alpha"]).not.toHaveProperty("params");
  });

  it("does not depend on the order the arrays were built in", () => {
    const shuffled: Design = {
      ...MAXIMAL,
      nodes: [...MAXIMAL.nodes].reverse(),
      edges: [...MAXIMAL.edges].reverse(),
      groups: [...(MAXIMAL.groups ?? [])].reverse(),
    };

    expect(JSON.stringify(toDesignDocument(shuffled))).toBe(JSON.stringify(document));
  });

  it("is byte-stable across calls", () => {
    expect(JSON.stringify(toDesignDocument(MAXIMAL))).toBe(JSON.stringify(document));
  });
});

describe("the layout document", () => {
  it("is absent when the design has no layout, which is what makes the file optional", () => {
    expect(toLayoutDocument(createSeedDesign(() => "n"))).toBeUndefined();
  });

  it("keeps the renderer's own keys, sorted after the ones it declares", () => {
    // The one mapping in this format that retains unknown keys — §6. Nothing
    // here is semantic, and a renderer extra has nowhere else to live.
    const layout = toLayoutDocument(MAXIMAL);
    expect(Object.keys(layout?.nodes["zeta"] ?? {})).toEqual([
      "x",
      "y",
      "layer",
      "collapsed",
      "gridCell",
    ]);
  });
});

describe("the workload document", () => {
  it("round-trips, profiles and all", () => {
    // `canonicalJson` for the same reason the design uses `canonicalDesignForm`
    // above: `segments` is an array here and a map on disk, so its order is
    // what a keyed mapping cannot carry — and the canonical form is where this
    // project already says the order of an id-bearing array is not semantic.
    expect(canonicalJson(fromWorkloadDocument(toWorkloadDocument(MAXIMAL_WORKLOAD)))).toBe(
      canonicalJson(MAXIMAL_WORKLOAD),
    );
  });

  it("makes the workload document a fixed point", () => {
    const document = toWorkloadDocument(MAXIMAL_WORKLOAD);
    expect(toWorkloadDocument(fromWorkloadDocument(document))).toEqual(document);
  });

  it("files segments under their ids in code-unit order", () => {
    const document = toWorkloadDocument(MAXIMAL_WORKLOAD);

    expect(Object.keys(document.segments)).toEqual(["read", "write"]);
    expect(document.segments["read"]).not.toHaveProperty("id");
    expect(Object.keys(document.segments["read"] ?? {})).toEqual([
      "label",
      "source",
      "rate",
      "kind",
      "payloadBytes",
      "color",
    ]);
  });

  it("refuses a profile override that names nothing to override", () => {
    // `WorkloadSpec` types these as `TrafficSegment.partial()`, so `id` is
    // optional and an override can name no segment. There is then no key to
    // write it under, so it is refused rather than dropped or invented.
    const nameless: WorkloadSpec = {
      ...MAXIMAL_WORKLOAD,
      profiles: [{ id: "peak", label: "Peak", rps: 1, segments: [{ rate: { share: 1 } }] }],
    };

    expect(() => toWorkloadDocument(nameless)).toThrow(
      /workload\.yaml: profiles\.peak\.segments\[0\] — .*names nothing to override/,
    );
  });
});

describe("a non-finite number", () => {
  const withReplicas = (replicas: number): Design => ({
    ...MAXIMAL,
    nodes: MAXIMAL.nodes.map((node) => (node.id === "zeta" ? { ...node, replicas } : node)),
  });

  it("is refused, and the refusal names the file and the path", () => {
    // Reaching past the schema on purpose: this is the case where a bad value
    // has already got in, which is the only way one arrives on the write path.
    expect(() => toDesignDocument(withReplicas(Number.POSITIVE_INFINITY))).toThrow(FormatError);
    expect(() => toDesignDocument(withReplicas(Number.NaN))).toThrow(
      `${DESIGN_FILE}: nodes.zeta.replicas — NaN is not a finite number`,
    );
  });

  it("is found inside an open record too, which no per-field check would reach", () => {
    const design: Design = {
      ...MAXIMAL,
      nodes: MAXIMAL.nodes.map((node) =>
        node.id === "zeta" ? { ...node, params: { rpsPerReplica: Number.NaN } } : node,
      ),
    };

    expect(() => toDesignDocument(design)).toThrow(/nodes\.zeta\.params\.rpsPerReplica/);
  });

  it("is refused in the layout file as well", () => {
    const design: Design = { ...MAXIMAL, layout: { zeta: { x: Number.NaN, y: 0 } } };

    expect(() => toLayoutDocument(design)).toThrow("layout.yaml: nodes.zeta.x");
  });
});
