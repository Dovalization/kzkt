import { canonicalDesignForm, canonicalJson } from "kzkt/design/canonical-form";
import { Edge, NodeInstance } from "kzkt/design/design";
import {
  DESIGN_FILE,
  fromDesignDocument,
  fromWorkloadDocument,
  toDesignDocument,
  toLayoutDocument,
  toWorkloadDocument,
} from "kzkt/design/format/document";
import { FormatError } from "kzkt/design/format/errors";
import { createScenarioSeedDesign, createSeedDesign } from "kzkt/design/new-design";
import { loadScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { MAXIMAL, MAXIMAL_WORKLOAD } from "./maximal";

import type { Design } from "kzkt/design/design";
import type { DesignDocument } from "kzkt/design/format/document";
import type { WorkloadSpec } from "kzkt/simulation/workload";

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
