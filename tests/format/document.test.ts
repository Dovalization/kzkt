import { canonicalDesignForm, canonicalJson } from "kzkt/design/canonical-form";
import { Edge, NodeInstance } from "kzkt/design/design";
import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { FormatError } from "kzkt/design/format/errors";
import { createScenarioSeedDesign, createSeedDesign } from "kzkt/design/new-design";
import { loadScenarioRegistry } from "kzkt/registry/loader";
import { WorkloadInput } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { MAXIMAL, MAXIMAL_WORKLOAD } from "./maximal";

import type { Design } from "kzkt/design/design";
import type { DesignDocument } from "kzkt/design/format/document";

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

const roundTripped = (design: Design): Design => fromDesignDocument(toDesignDocument(design));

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

  it("has no id of its own — a design is identified by where it lives", () => {
    expect(document).not.toHaveProperty("id");
  });

  it("writes declared keys in declaration order, not alphabetically", () => {
    // `layout` and `routes` LAST, which is the one position in this order that
    // was chosen rather than inherited: they are the generated half, and a
    // rearranged board must not push a semantic hunk down the page. `routes`
    // follows `layout` because a route is read against the positions it was
    // aimed between.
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
      "serviceTimeP50Ms",
      "serviceTimeP99Ms",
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

  it("keeps the two fields only a migration writes off the `Design` it rebuilds", () => {
    // `writtenBy` and `migratedFrom` are provenance about a FILE, and a design
    // loaded, edited and saved is a fresh write of current content — so they do
    // not survive into the in-memory type. `docs/FORMAT.md` §5.2.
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
    expect(toDesignDocument(createSeedDesign(() => "n"))).not.toHaveProperty("layout");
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
    // `canonicalJson` for the same reason the design uses `canonicalDesignForm`
    // above: `segments` is an array here and a map on disk, so its order is
    // what a keyed mapping cannot carry — and the canonical form is where this
    // project already says the order of an id-bearing array is not semantic.
    expect(canonicalJson(toWorkload(documentWith(MAXIMAL_WORKLOAD)))).toBe(
      canonicalJson(MAXIMAL_WORKLOAD),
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

    expect(Object.keys(workload?.segments ?? {})).toEqual(["read", "write"]);
    expect(workload?.segments["read"]).not.toHaveProperty("id");
    expect(Object.keys(workload?.segments["read"] ?? {})).toEqual([
      "label",
      "source",
      "rate",
      "kind",
      "payloadBytes",
      "color",
    ]);
  });

  it("cannot be handed an override that names nothing, because the schema says so", () => {
    // The writer used to refuse this at runtime, naming the profile and the
    // index. `id` is required on a profile's segment override now, so the
    // refusal is unreachable and gone — the schema turns it away first, and
    // this is where that is pinned. `docs/MILESTONE-19.md`.
    const nameless = {
      ...MAXIMAL_WORKLOAD,
      profiles: [{ id: "peak", label: "Peak", rps: 1, segments: [{ rate: { share: 1 } }] }],
    };

    const parsed = WorkloadInput.safeParse(nameless);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.path.join(".")).toBe("profiles.0.segments.0.id");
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
        node.id === "zeta" ? { ...node, params: { rpsPerReplica: Number.NaN } } : node,
      ),
    };

    expect(() => toDesignDocument(design)).toThrow(/nodes\.zeta\.params\.rpsPerReplica/);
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
   * `docs/FORMAT.md` §8.2: a writer emits the LOWEST version able to express
   * what the document contains, not the newest one it knows.
   *
   * Stamping `latest` unconditionally is the tempting simplification and it is
   * the one that breaks a team: a save from an upgraded machine would become
   * unreadable to everyone else, over a field the file does not even use.
   */
  /*
   * MAXIMAL declares BOTH raising features, so each case strips what it is not
   * testing — otherwise every answer is `@4` and the function looks constant.
   * The node params go too: a design naming the service-time pair needs `@4`
   * whatever its edges say.
   */
  const withNetwork = (networkMs: number | undefined): Design => ({
    ...MAXIMAL,
    nodes: MAXIMAL.nodes.map((node) => {
      const { params: _params, provenance: _provenance, ...bare } = node;
      return bare;
    }),
    edges: MAXIMAL.edges.map(({ networkMs: _declared, ...edge }) => ({
      ...edge,
      ...(networkMs === undefined ? {} : { networkMs }),
    })),
  });

  it("stays at @2 while nothing in it needs @3", () => {
    const plain = withNetwork(undefined);

    expect(toDesignDocument(plain).schema).toBe("sdc/design@2");
    expect(Object.values(toDesignDocument(plain).edges)[0]).not.toHaveProperty("networkMs");
  });

  it("moves to @3 exactly when an edge declares a network cost", () => {
    expect(toDesignDocument(withNetwork(12)).schema).toBe("sdc/design@3");
  });

  it("drops back to @2 when the field that raised it is removed", () => {
    // The version is a statement about content, so it is not a ratchet: taking
    // the field back out makes the file readable to an older build again.
    const raised = fromDesignDocument(toDesignDocument(withNetwork(12)));

    expect(toDesignDocument(withNetwork(undefined)).schema).toBe("sdc/design@2");
    expect(toDesignDocument(raised).schema).toBe("sdc/design@3");
  });
});

describe("the version a rename asks for", () => {
  /**
   * `@4` is the first version to move on a param KEY rather than a field, and
   * §5.3 calls param keys registry references — so the writer looks for a name
   * in an open map rather than for a property the schema declares.
   */
  const namingTheTail = (params: Record<string, number>): Design => ({
    ...MAXIMAL,
    nodes: MAXIMAL.nodes.map((node) => ({ ...node, params, provenance: undefined })),
    edges: MAXIMAL.edges.map(({ networkMs: _declared, ...edge }) => edge),
  });

  it("takes @4 for either half of the pair", () => {
    expect(toDesignDocument(namingTheTail({ serviceTimeP50Ms: 40 })).schema).toBe("sdc/design@4");
    expect(toDesignDocument(namingTheTail({ serviceTimeP99Ms: 120 })).schema).toBe("sdc/design@4");
  });

  it("stays below @4 for a design that states no service time", () => {
    // The rename reaches only the designs it renamed something in. Everything
    // else keeps the version it had, which is what stops a rename from making
    // the whole corpus unreadable to a pinned build.
    expect(toDesignDocument(namingTheTail({ rpsPerReplica: 800 })).schema).toBe("sdc/design@2");
  });

  it("takes @4 for a provenance entry alone, since the claim names the key too", () => {
    const claimed: Design = {
      ...MAXIMAL,
      nodes: MAXIMAL.nodes.map((node) => ({
        ...node,
        params: undefined,
        provenance: { serviceTimeP99Ms: { source: "measured" } },
      })),
      edges: MAXIMAL.edges.map(({ networkMs: _declared, ...edge }) => edge),
    };

    expect(toDesignDocument(claimed).schema).toBe("sdc/design@4");
  });
});
