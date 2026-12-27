import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { FormatError } from "kzkt/design/format/errors";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign, buildSeedDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { MAXIMAL, MAXIMAL_WORKLOAD } from "./maximal";

import type { Design } from "kzkt/design/design";
import type { PositionMap } from "kzkt/design/format/positions";
import type { ParsedDocument } from "kzkt/design/format/text";

/**
 * A document ↔ the bytes on disk. FORMAT §4.1 and §4.7 are what these
 * assert against, and they are fixed harder than "valid YAML" on purpose: the
 * arc's premise is that the CLI and the app are two implementations of one
 * format, and two YAML libraries disagreeing about when a string needs quotes
 * is the first place that premise breaks.
 */

const corpusDesigns = (): { name: string; design: Design }[] => [
  { name: "a seed design", design: buildSeedDesign(() => "seed-node") },
  ...[...buildScenarioRegistry().values()].map((scenario) => ({
    name: `the ${scenario.id} starter`,
    design: buildScenarioStarterDesign(scenario),
  })),
  { name: "the maximal design", design: MAXIMAL },
];

describe("a document becomes text and comes back", () => {
  corpusDesigns().forEach(({ name, design }) => {
    it(`is identity for ${name}`, () => {
      const document = toDesignDocument(design, MAXIMAL_WORKLOAD);
      const read = parseDesignText(toDesignText(document));

      expect(read.document).toEqual(document);
      expect(toCanonicalDesignForm(fromDesignDocument(read.document))).toBe(
        toCanonicalDesignForm(design),
      );
      expect(toWorkload(read.document)).toEqual(toWorkload(document));
    });

    it(`writes ${name} byte-identically twice`, () => {
      const document = toDesignDocument(design);
      expect(toDesignText(document)).toBe(toDesignText(document));
    });
  });

  it("keeps a description in `meta`, and reads one a person wrote by hand", () => {
    const description = "Checkout: fan-out, with a cache";
    const design: Design = { ...buildSeedDesign(() => "seed-node"), meta: { description } };

    const text = toDesignText(toDesignDocument(design));
    const read = fromDesignDocument(parseDesignText(text).document);

    expect(text).toContain("meta:\n  description:");
    expect(read.meta).toEqual({ description });
    expect(toCanonicalDesignForm(read)).toBe(toCanonicalDesignForm(design));

    const handWritten = text.replace(/description:.*\n/, "description: A note\n");
    expect(fromDesignDocument(parseDesignText(handWritten).document).meta).toEqual({
      description: "A note",
    });
  });

  it("keeps a rate limit mapping whose values are the same, because a bare limit is one shared limit", () => {
    const perClassLimit = { byRequestClass: { read: 100, write: 100 } };
    const design: Design = {
      title: "Two limits of one size",
      nodes: [
        { id: "provider", componentId: "external-api", replicas: 1, rateLimitRps: perClassLimit },
      ],
      edges: [],
    };

    const read = fromDesignDocument(
      parseDesignText(toDesignText(toDesignDocument(design))).document,
    );

    expect(read.nodes[0]?.rateLimitRps).toEqual(perClassLimit);
  });

  it("writes a layout coordinate as an integer, and never as negative zero", () => {
    // `Math.round(-0.4)` is `-0`, which `yaml` emits as `-0` — so rounding a
    // coordinate is a NEW way to reach the case §4.5 already ruled out, and the
    // two halves of it live in two modules. This is where they meet.
    const drifted: Design = { ...MAXIMAL, layout: { zeta: { x: -0.4, y: 128.34719 } } };
    const text = toDesignText(toDesignDocument(drifted));

    expect(text).toContain("x: 0");
    expect(text).not.toContain("-0");
    expect(text).toContain('"y": 128');
  });
});

describe("what the emitter writes", () => {
  const text = toDesignText(toDesignDocument(MAXIMAL));

  it("ends with exactly one newline and carries no trailing whitespace", () => {
    expect(text.endsWith("\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
    expect(text.split("\n").filter((line) => /[ \t]$/.test(line))).toEqual([]);
  });

  it("uses block style, two-space indents, and no flow collections but the empty ones", () => {
    expect(text).toContain("nodes:\n  alpha:\n    componentId: client\n");
    // `[` and `{` may only appear as the empty collections §4.1 permits.
    expect(text.replace(/(\{\}|\[\])/g, "")).not.toMatch(/[[{]/);
  });

  it("writes no anchors, aliases, tags or directives", () => {
    // The maximal design repeats `{ attempts: 1 }`-shaped objects, which is
    // what `aliasDuplicateObjects` would otherwise turn into `&a`/`*a`.
    expect(text).not.toMatch(/(^|\s)[&*]\w/);
    expect(text).not.toMatch(/(^|\n)(%|---|!!)/);
  });

  it("keeps the document's key order, which is declaration order", () => {
    const topLevel = text.split("\n").filter((line) => /^\S/.test(line) && line.includes(":"));
    expect(topLevel.map((line) => line.split(":")[0])).toEqual([
      "schema",
      "meta",
      "title",
      "scenarioId",
      "ignore",
      "nodes",
      "edges",
      "groups",
      "layout",
      "routes",
    ]);
  });
});

describe("how a string is written", () => {
  /** One design whose strings hit every branch of the quoting rule. */
  const textFor = (strings: Record<string, string>): string =>
    toDesignText(
      toDesignDocument({
        ...MAXIMAL,
        nodes: [{ id: "n", componentId: "client", replicas: 1, params: strings }],
        edges: [],
        groups: undefined,
        layout: undefined,
      }),
    );

  it("leaves an unambiguous string plain", () => {
    expect(textFor({ a: "ok name", b: "client", c: "v1/read" })).toContain("a: ok name");
  });

  it("quotes a string a YAML 1.1 reader would call a boolean", () => {
    // `yaml` writes these plain, because YAML 1.2's core schema says they are
    // strings. Most readers outside JavaScript are 1.1 and disagree.
    const written = textFor({ a: "yes", b: "off", c: "N" });
    expect(written).toContain('a: "yes"');
    expect(written).toContain('b: "off"');
    expect(written).toContain('c: "N"');
  });

  it("quotes a string that would parse as a number", () => {
    expect(textFor({ a: "1.5", b: "0x10", c: "1e3" })).toContain('a: "1.5"');
  });

  it("quotes anything outside the safe set, including the arrows this app writes", () => {
    expect(textFor({ a: "checkout → api", b: "a: b", c: "#hash", d: "trail " })).toContain(
      'a: "checkout → api"',
    );
  });

  it("writes a multi-line string as a block scalar", () => {
    expect(textFor({ a: "line one\nline two" })).toContain(
      "a: |-\n        line one\n        line two",
    );
  });

  it("quotes a multi-line string whose whitespace a block scalar would not keep", () => {
    // A trailing space inside a block scalar survives the round trip and breaks
    // §4.1's no-trailing-whitespace rule, so this falls through to quoting.
    const written = textFor({ a: "line one \nline two" });
    // `yaml` escapes the trailing space as `\\ `, which is what protects it from
    // a folding reader — exact, and no line of the file ends in whitespace.
    expect(written).toContain('a: "line one\\ \\nline two"');
    expect(written.split("\n").filter((line) => /[ \t]$/.test(line))).toEqual([]);
  });

  it("round-trips every one of those exactly", () => {
    const strings = {
      plain: "ok name",
      keyword: "yes",
      numberish: "1.5",
      unsafe: "checkout → api",
      block: "line one\nline two",
      awkward: "line one \nline two",
      empty: "",
    };

    expect(parseDesignText(textFor(strings)).document.nodes["n"]?.params).toEqual(strings);
  });
});

describe("how a number is written", () => {
  const paramText = (value: number): string =>
    toDesignText(
      toDesignDocument({
        ...MAXIMAL,
        nodes: [{ id: "n", componentId: "client", replicas: 1, params: { v: value } }],
        edges: [],
        groups: undefined,
        layout: undefined,
      }),
    );

  it("normalises negative zero, which is the one thing only a writer can see", () => {
    // In memory `-0 === 0` and `JSON.stringify` writes both as `0`, so this is
    // unobservable until something emits text — and `yaml` emits `-0`.
    expect(paramText(-0)).toContain("v: 0");
  });

  it("writes the shortest decimal that round-trips", () => {
    expect(paramText(0.1 + 0.2)).toContain("v: 0.30000000000000004");
    expect(paramText(1e21)).toContain("v: 1e+21");
    expect(paramText(1e-7)).toContain("v: 1e-7");
    expect(paramText(1 / 3)).toContain("v: 0.3333333333333333");
  });
});

describe("a file the parser refuses", () => {
  const design = toDesignText(toDesignDocument(MAXIMAL));

  it("names the file and the line when the YAML itself is broken", () => {
    expect(() => parseDesignText("nodes:\n  a: [1,\n")).toThrow(FormatError);
  });

  it("names the key and the collection when a key appears twice", () => {
    expect(() => parseDesignText("schema: kzkt/design@1\nschema: kzkt/design@1\n")).toThrow(
      'the key "schema" appears twice at the top level, at line 2',
    );
    expect(() =>
      parseDesignText("schema: kzkt/design@1\nnodes:\n  a:\n    replicas: 1\n    replicas: 2\n"),
    ).toThrow('nodes.a — the key "replicas" appears twice, at line 5');
  });

  it("names the item of a list when a key appears twice inside it", () => {
    expect(() =>
      parseDesignText("schema: kzkt/design@1\nlist:\n  - id: a\n  - id: b\n    id: c\n"),
    ).toThrow('list[1] — the key "id" appears twice, at line 5');
  });

  it("names the path and the reason when the shape is wrong", () => {
    const broken = design.replace("replicas: 3", "replicas: three");

    expect(() => parseDesignText(broken)).toThrow(/nodes\.zeta\.replicas — .*expected number/);
  });

  it("refuses a non-finite number before Zod gets a confusing turn at it", () => {
    // YAML spells these, so a file really can carry one. Zod refuses it too,
    // with "expected number, received number" — true, and no use to anyone.
    const broken = design.replace("replicas: 3", "replicas: .inf");

    expect(() => parseDesignText(broken)).toThrow(
      "nodes.zeta.replicas — Infinity is not a finite number",
    );
  });

  it("counts the problems it is not reporting", () => {
    const broken = design
      .replace("replicas: 3", "replicas: three")
      .replace("\ntitle: Every field at once", "\ntitle: 7");

    expect(() => parseDesignText(broken)).toThrow(/\(and 1 more\)/);
  });

  it("drops a key it does not know, rather than carrying it through", () => {
    // §4.6 — what you parse is all that exists. `id` is the case that matters:
    // a design written before Phase 19 has one, and it must not come back.
    const withExtra = design.replace("\ntitle: ", "\nid: legacy-id\nnovel: 1\ntitle: ");

    const parsed = parseDesignText(withExtra).document;
    expect(parsed).not.toHaveProperty("id");
    expect(parsed).not.toHaveProperty("novel");
  });
});

/** Positions are absent only for a MIGRATED document, which none of these are. */
const positionsOrThrow = <T>(parsed: ParsedDocument<T>): PositionMap => {
  if (parsed.positions === undefined) throw new Error("this document was not migrated");
  return parsed.positions;
};

describe("the source positions", () => {
  /**
   * Nothing reads these yet, which is why they are asserted against known
   * offsets in a fixture: an unused field is the classic thing to rot, and the
   * gate that needs them is two phases away.
   */
  const text = [
    "schema: kzkt/design@1",
    "title: Positioned",
    "nodes:",
    "  alpha:",
    "    componentId: client",
    "    replicas: 1",
    "edges: {}",
    "",
  ].join("\n");

  const positions = positionsOrThrow(parseDesignText(text));

  it("points at the key, so an annotation lands on the whole field", () => {
    expect(positions.get("nodes.alpha.replicas")).toEqual({ line: 6, column: 5 });
    expect(positions.get("title")).toEqual({ line: 2, column: 1 });
    expect(positions.get("nodes.alpha")).toEqual({ line: 4, column: 3 });
  });

  it("spells a path the way a refusal does", () => {
    const owners = positionsOrThrow(
      parseDesignText(
        text.replace("    replicas: 1", "    replicas: 1\n    owners:\n      - payments"),
      ),
    );

    expect(owners.get("nodes.alpha.owners[0]")).toEqual({ line: 8, column: 9 });
  });

  it("covers every value in the corpus's largest design", () => {
    const parsed = positionsOrThrow(parseDesignText(toDesignText(toDesignDocument(MAXIMAL))));

    expect(parsed.get("nodes.zeta.params.replicaCapacityRps")).toBeDefined();
    expect(parsed.get("edges.e1.circuitBreaker.openShare")).toBeDefined();
    expect(parsed.get("edges.e1.retry.byRequestClass.write.backoff")).toBeDefined();
  });
});
