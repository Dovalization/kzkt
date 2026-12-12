import { toCanonicalDesignForm, toCanonicalJson } from "kzkt/design/canonical-form";
import { Edge, NodeInstance } from "kzkt/design/design";
import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { FormatError } from "kzkt/design/format/errors";
import { buildScenarioSeedDesign, buildSeedDesign } from "kzkt/design/new-design";
import { loadScenarioRegistry } from "kzkt/registry/loader";
import { WorkloadInput } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { MAXIMAL, MAXIMAL_WORKLOAD } from "./maximal";

import type { Design } from "kzkt/design/design";
import type { DesignDocument } from "kzkt/design/format/document";

/**
 * `Design` ↔ `DesignDocument`, which is the half of the file format that has
 * nothing to do with YAML. FORMAT is what these assert against.
 *
 * **The round trip is identity in the sense this project already defines
 * identity, which is `toCanonicalDesignForm`.** Phase 19 asks for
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
  { name: "a seed design", design: buildSeedDesign(() => "seed-node") },
  ...[...loadScenarioRegistry().values()].map((scenario) => ({
    name: `the ${scenario.id} starter`,
    design: buildScenarioSeedDesign(scenario),
  })),
  { name: "the maximal design", design: MAXIMAL },
];

const roundTripped = (design: Design): Design => fromDesignDocument(toDesignDocument(design));

describe("a design becomes a document and comes back", () => {
  corpusDesigns().forEach(({ name, design }) => {
    it(`is identity for ${name}`, () => {
      expect(toCanonicalDesignForm(roundTripped(design))).toBe(toCanonicalDesignForm(design));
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
      expect(toDesignDocument(fromDesignDocument(document))).toEqual(document);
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

  it("keeps a group's owners out of the file until the schema line that carries them", () => {
    const owned: Design = {
      ...MAXIMAL,
      groups: (MAXIMAL.groups ?? []).map((group) => ({ ...group, owners: ["payments"] })),
    };

    const document = toDesignDocument(owned);

    expect(Object.values(document.groups ?? {}).some((group) => "owners" in group)).toBe(false);
  });

  it("has no id of its own — a design is identified by where it lives", () => {
    expect(document).not.toHaveProperty("id");
  });

  it("writes declared keys in declaration order, not alphabetically", () => {
    // `layout` and `routes` LAST, which is the one position in this order that
    // was chosen rather than inherited: they are the generated half, and a
    // rearranged board must not push a semantic hunk down the page. `routes`
    // follows `layout` because a route is read against the positions it was
    // fixed between.
    expect(Object.keys(toDesignDocument(MAXIMAL, MAXIMAL_WORKLOAD))).toEqual([
      "schema",
      "meta",
      "title",
      "scenarioId",
      "nodes",
      "edges",
      "groups",
      "workload",
      "layout",
      "routes",
    ]);
    // Alphabetical would put `carries` above `fanout` above `from`, which is
    // the ordering FORMAT §4.2 exists to rule out.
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
      "replicaCapacityRps",
      "serviceTimeP50Ms",
      "serviceTimeP99Ms",
    ]);

    const fanout = document.edges["e1"]?.fanout;
    expect(Object.keys(typeof fanout === "object" ? fanout.byRequestClass : {})).toEqual([
      "read",
      "write",
    ]);
  });

  it("keeps string arrays in the order they were authored", () => {
    // `carries` and `tags` have no key to sort on, and their order may mean
    // something — `canonicalise` leaves them alone for the same reason.
    expect(document.edges["e1"]?.carries).toEqual(["write", "read"]);
    expect(document.groups?.["g1"]?.tags).toEqual(["ownership", "trust-zone"]);
  });

  it("keeps the two fields only a migration writes off the `Design` it rebuilds", () => {
    // `writtenBy` and `migratedFrom` are provenance about a FILE, and a design
    // loaded, edited and saved is a fresh write of current content — so they do
    // not survive into the in-memory type. FORMAT §5.2.
    const migrated: DesignDocument = {
      ...document,
      meta: { ...document.meta, writtenBy: "kzkt@1.4.0", migratedFrom: "sdc/design@0" },
    };

    expect(fromDesignDocument(migrated).meta).toEqual(MAXIMAL.meta);
    expect(toDesignDocument(fromDesignDocument(migrated))).toEqual(document);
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

describe("the layout section", () => {
  it("is absent when the design has no layout, which is invariant 5 as a key you can not-have", () => {
    expect(toDesignDocument(buildSeedDesign(() => "n"))).not.toHaveProperty("layout");
  });

  it("keeps the renderer's own keys, sorted after the ones it declares", () => {
    // The one mapping in this format that retains unknown keys — §6. Nothing
    // here is semantic, and a renderer extra has nowhere else to live.
    const document = toDesignDocument(MAXIMAL);
    expect(Object.keys(document.layout?.["zeta"] ?? {})).toEqual([
      "x",
      "y",
      "layer",
      "collapsed",
      "gridCell",
    ]);
  });

  it("rounds coordinates, so a value nobody could have chosen never reaches a file", () => {
    const drifted: Design = { ...MAXIMAL, layout: { zeta: { x: 128.34719, y: -47.6 } } };
    const layout = toDesignDocument(drifted).layout?.["zeta"];

    expect(layout?.x).toBe(128);
    expect(layout?.y).toBe(-48);
  });

  it("does not round `layer`, where a fraction is the signal rather than the noise", () => {
    // `layer: 1.5` is somebody putting a node between two others by hand.
    // Rounding a coordinate moves a node by less than a pixel; rounding this
    // restacks their board.
    const between: Design = { ...MAXIMAL, layout: { zeta: { x: 0, y: 0, layer: 1.5 } } };
    expect(toDesignDocument(between).layout?.["zeta"]?.layer).toBe(1.5);
  });

  it("makes a sub-unit move produce an identical document", () => {
    // The property the whole one-file decision rests on: co-locating layout is
    // only acceptable if layout stops churning the diff.
    const before: Design = { ...MAXIMAL, layout: { zeta: { x: 96, y: 48 } } };
    const nudged: Design = { ...MAXIMAL, layout: { zeta: { x: 96.4, y: 47.7 } } };

    expect(toDesignDocument(nudged)).toEqual(toDesignDocument(before));
  });
});

describe("the workload section", () => {
  const documentWith = (workload: WorkloadInput) => toDesignDocument(MAXIMAL, workload);

  it("round-trips, profiles and all", () => {
    // `toCanonicalJson` for the same reason the design uses `toCanonicalDesignForm`
    // above: `segments` is an array here and a map on disk, so its order is
    // what a keyed mapping cannot carry — and the canonical form is where this
    // project already says the order of an id-bearing array is not semantic.
    expect(toCanonicalJson(toWorkload(documentWith(MAXIMAL_WORKLOAD)))).toBe(
      toCanonicalJson(MAXIMAL_WORKLOAD),
    );
  });

  it("is absent when no workload was handed in, which is what keeps invariant 4", () => {
    // `fromDesignDocument` must not be able to smuggle traffic into a `Design`,
    // and the way it cannot is that the workload comes out through another door.
    expect(toDesignDocument(MAXIMAL)).not.toHaveProperty("workload");
    expect(toWorkload(toDesignDocument(MAXIMAL))).toBeUndefined();
    expect(fromDesignDocument(documentWith(MAXIMAL_WORKLOAD))).not.toHaveProperty("workload");
  });

  it("makes the document a fixed point with the workload carried back through", () => {
    const document = documentWith(MAXIMAL_WORKLOAD);
    const again = toDesignDocument(fromDesignDocument(document), toWorkload(document));
    expect(again).toEqual(document);
  });

  it("files segments under their ids in code-unit order", () => {
    const workload = documentWith(MAXIMAL_WORKLOAD).workload;

    expect(Object.keys(workload?.requestClasses ?? {})).toEqual(["read", "write"]);
    expect(workload?.requestClasses["read"]).not.toHaveProperty("id");
    expect(Object.keys(workload?.requestClasses["read"] ?? {})).toEqual([
      "label",
      "entryNodeId",
      "traffic",
      "kind",
      "payloadBytes",
      "color",
    ]);
  });

  it("cannot be handed an override that names nothing, because the schema says so", () => {
    // The writer used to refuse this at runtime, naming the profile and the
    // index. `id` is required on a profile's segment override now, so the
    // refusal is unreachable and gone — the schema turns it away first, and
    // this is where that is fixed. Phase 19.
    const nameless = {
      ...MAXIMAL_WORKLOAD,
      profiles: [{ id: "peak", label: "Peak", rps: 1, requestClasses: [{ rate: { share: 1 } }] }],
    };

    const parsed = WorkloadInput.safeParse(nameless);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path.join(".")).toBe("profiles.0.requestClasses.0.id");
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
      `nodes.zeta.replicas — NaN is not a finite number`,
    );
  });

  it("is found inside an open record too, which no per-field check would reach", () => {
    const design: Design = {
      ...MAXIMAL,
      nodes: MAXIMAL.nodes.map((node) =>
        node.id === "zeta" ? { ...node, params: { replicaCapacityRps: Number.NaN } } : node,
      ),
    };

    expect(() => toDesignDocument(design)).toThrow(/nodes\.zeta\.params\.replicaCapacityRps/);
  });

  it("is refused in the layout section as well, which one walk now covers", () => {
    const design: Design = { ...MAXIMAL, layout: { zeta: { x: Number.NaN, y: 0 } } };

    expect(() => toDesignDocument(design)).toThrow("layout.zeta.x");
  });

  it("is refused in the workload section too", () => {
    const workload: WorkloadInput = { ...MAXIMAL_WORKLOAD, rps: Number.POSITIVE_INFINITY };

    expect(() => toDesignDocument(MAXIMAL, workload)).toThrow("workload.rps");
  });
});

describe("the version a document declares", () => {
  /**
   * FORMAT §8.2: a writer emits the LOWEST version able to express
   * what the document contains, not the newest one it knows.
   *
   * Stamping `latest` unconditionally is the tempting simplification and it is
   * the one that breaks a team: a save from an upgraded machine would become
   * unreadable to everyone else, over a field the file does not even use.
   *
   * **Built up rather than stripped down.** These read against a bare design
   * and add exactly the one thing under test, because the alternative — taking
   * MAXIMAL and removing what each case is not about — needed a new deletion
   * every time a version shipped, and a case that forgot one silently tested
   * the wrong version.
   */
  const bare: Design = {
    title: "Bare",
    nodes: [{ id: "alpha", componentId: "app-server", replicas: 1 }],
    edges: [],
  };

  const nodeWith = (patch: Partial<Design["nodes"][number]>): Design => ({
    ...bare,
    nodes: bare.nodes.map((node) => ({ ...node, ...patch })),
  });

  it("stays at @2 for a design that uses nothing newer", () => {
    expect(toDesignDocument(bare).schema).toBe("sdc/design@2");
  });

  it("takes @3 exactly when an edge declares a network cost", () => {
    const priced: Design = {
      ...bare,
      nodes: [...bare.nodes, { id: "zeta", componentId: "sql-store", replicas: 1 }],
      edges: [
        {
          id: "e1",
          from: { nodeId: "alpha" },
          to: { nodeId: "zeta" },
          mode: "sync",
          fanout: 1,
          networkMs: 12,
        },
      ],
    };

    expect(toDesignDocument(priced).schema).toBe("sdc/design@3");
    expect(
      toDesignDocument({ ...priced, edges: priced.edges.map(({ networkMs: _n, ...e }) => e) })
        .schema,
    ).toBe("sdc/design@2");
  });

  it("takes @4 for either half of the service-time pair", () => {
    // `@4` renamed a param KEY rather than adding a field, and §5.3 calls param
    // keys registry references — so the writer looks for a name in an open map.
    expect(toDesignDocument(nodeWith({ params: { serviceTimeP50Ms: 40 } })).schema).toBe(
      "sdc/design@4",
    );
    expect(toDesignDocument(nodeWith({ params: { serviceTimeP99Ms: 120 } })).schema).toBe(
      "sdc/design@4",
    );
  });

  it("takes @4 for a provenance entry alone, since the claim names the key too", () => {
    expect(
      toDesignDocument(nodeWith({ provenance: { serviceTimeP99Ms: { source: "measured" } } }))
        .schema,
    ).toBe("sdc/design@4");
  });

  it("stays below @4 for a param the rename did not touch", () => {
    expect(toDesignDocument(nodeWith({ params: { replicaCapacityRps: 800 } })).schema).toBe(
      "sdc/design@2",
    );
  });

  it("takes @5 when a node declares an autoscaling policy", () => {
    expect(toDesignDocument(nodeWith({ autoscale: { maxReplicas: 12 } })).schema).toBe(
      "sdc/design@5",
    );
  });

  it("is not a ratchet: removing the feature drops the version back", () => {
    // The version is a statement about content, so it goes down when someone
    // removes the last use of a newer feature. This reads oddly in a diff and
    // is what keeps a file readable to a build that never needed the field.
    expect(toDesignDocument(nodeWith({ autoscale: undefined })).schema).toBe("sdc/design@2");
  });

  it("answers with the highest version anything in it needs", () => {
    // Clauses are tested highest-first, so a document needing `@5` is never
    // asked whether it also needs `@4`.
    expect(
      toDesignDocument(
        nodeWith({ autoscale: { maxReplicas: 12 }, params: { serviceTimeP50Ms: 40 } }),
      ).schema,
    ).toBe("sdc/design@5");
  });

  it("takes @7 when a circuit breaker leaves out its threshold or its open time", () => {
    const breakerWith = (circuitBreaker: NonNullable<Design["edges"][number]["circuitBreaker"]>) =>
      toDesignDocument({
        ...bare,
        nodes: [...bare.nodes, { id: "zeta", componentId: "sql-store", replicas: 1 }],
        edges: [
          {
            id: "e1",
            from: { nodeId: "alpha" },
            to: { nodeId: "zeta" },
            mode: "sync",
            fanout: 1,
            circuitBreaker,
          },
        ],
      }).schema;

    expect(breakerWith({ openShare: 0.2 })).toBe("sdc/design@7");
    expect(breakerWith({ errorRateThreshold: 0.5, openShare: 0.2 })).toBe("sdc/design@7");
    expect(breakerWith({ errorRateThreshold: 0.5, openMs: 5000 })).toBe("sdc/design@2");
  });

  it("takes @6 when a node holds an observed figure", () => {
    expect(toDesignDocument(nodeWith({ observed: { latencyP99Ms: 14.4 } })).schema).toBe(
      "sdc/design@6",
    );
  });

  it("takes @6 when a node says that the import assumed a field", () => {
    expect(
      toDesignDocument(nodeWith({ provenance: { component: { source: "assumed" } } })).schema,
    ).toBe("sdc/design@6");
  });

  it("takes @6 when an edge says that the import assumed a field", () => {
    const guessed: Design = {
      ...bare,
      nodes: [...bare.nodes, { id: "zeta", componentId: "sql-store", replicas: 1 }],
      edges: [
        {
          id: "e1",
          from: { nodeId: "alpha" },
          to: { nodeId: "zeta" },
          mode: "sync",
          fanout: 1,
          provenance: { mode: { source: "assumed" } },
        },
      ],
    };

    expect(toDesignDocument(guessed).schema).toBe("sdc/design@6");
  });

  it("takes @6 when the workload says where its rate came from", () => {
    const workload: WorkloadInput = {
      rps: 200,
      requestClasses: [{ id: "all", label: "All", entryNodeId: "alpha", traffic: { share: 1 } }],
      provenance: { rps: { source: "assumed" } },
    };

    expect(toDesignDocument(bare, workload).schema).toBe("sdc/design@6");
  });

  it("stays below @6 for a measured or a derived entry", () => {
    expect(
      toDesignDocument(
        nodeWith({ provenance: { replicas: { source: "derived" }, note: { source: "measured" } } }),
      ).schema,
    ).toBe("sdc/design@2");
  });
});

describe("the observed figures of a node", () => {
  const observedDesign: Design = {
    title: "Observed",
    nodes: [
      {
        id: "cart",
        componentId: "app-server",
        replicas: 1,
        observed: {
          requestCount: 18,
          latencyP99Ms: 14.4,
          latencyP50HighMs: 7.1,
          rps: 1.05,
          latencyP50LowMs: 4.2,
          latencyP50Ms: 5.3,
        },
      },
    ],
    edges: [],
  };

  it("come back from a document as they went in", () => {
    expect(roundTripped(observedDesign).nodes[0]?.observed).toEqual({
      rps: 1.05,
      latencyP50Ms: 5.3,
      latencyP50LowMs: 4.2,
      latencyP50HighMs: 7.1,
      latencyP99Ms: 14.4,
      requestCount: 18,
    });
  });

  it("are written in declaration order, whatever order the caller used", () => {
    expect(Object.keys(toDesignDocument(observedDesign).nodes["cart"]?.observed ?? {})).toEqual([
      "rps",
      "latencyP50Ms",
      "latencyP50LowMs",
      "latencyP50HighMs",
      "latencyP99Ms",
      "requestCount",
    ]);
  });

  it("stay sparse: a figure that nobody observed is not written", () => {
    const partial: Design = {
      ...observedDesign,
      nodes: observedDesign.nodes.map((node) => ({ ...node, observed: { latencyP99Ms: 14.4 } })),
    };

    expect(toDesignDocument(partial).nodes["cart"]?.observed).toEqual({ latencyP99Ms: 14.4 });
  });

  it("keep a design at its version when it uses none of the count and the interval", () => {
    const withoutCount: Design = {
      ...observedDesign,
      nodes: observedDesign.nodes.map((node) => ({
        ...node,
        observed: { rps: 1.05, latencyP50Ms: 5.3 },
      })),
    };

    expect(toDesignDocument(withoutCount).schema).toBe(toDesignDocument(observedDesign).schema);
  });
});

describe("the provenance of a workload", () => {
  const workload: WorkloadInput = {
    rps: 1.72,
    requestClasses: [{ id: "all", label: "All", entryNodeId: "alpha", traffic: { share: 1 } }],
    provenance: { rps: { source: "measured" } },
  };

  it("comes back from a document as it went in", () => {
    expect(toWorkload(toDesignDocument(MAXIMAL, workload))?.provenance).toEqual({
      rps: { source: "measured" },
    });
  });

  it("is absent from a document whose workload states none", () => {
    const { provenance: _provenance, ...unmarked } = workload;

    expect(toDesignDocument(MAXIMAL, unmarked).workload).not.toHaveProperty("provenance");
  });
});
