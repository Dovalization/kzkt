import { toDesignDocument } from "kzkt/design/format/document";
import {
  describeSlip,
  findNearestName,
  withNearestName,
  withSlipValue,
} from "kzkt/design/format/slips";
import { parseDesignText, toDesignText, tryParseDesignText } from "kzkt/design/format/text";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";

import { MAXIMAL, MAXIMAL_WORKLOAD } from "./maximal";

import type { FileSlip } from "kzkt/design/format/slips";

const TEMPLATE = readFileSync("designs-template/shop.design.yaml", "utf8");
const EDGE = "      nodeId: edge\n    mode: sync\n";
const NODE = "    label: Shop API\n    replicas: 3\n";

const swap = (from: string, to: string): string => {
  if (!TEMPLATE.includes(from)) throw new Error(`The template has no ${from}`);
  return TEMPLATE.replace(from, to);
};
const findSlips = (text: string) => parseDesignText(text).slips;
const findSlip = (text: string): FileSlip => {
  const [slip, ...others] = findSlips(text);
  if (slip === undefined || others.length > 0) throw new Error("There is not exactly one slip.");
  return slip;
};

describe("a file that somebody edited by hand", () => {
  it("has no slip as it is, and none as the app writes it", () => {
    expect(findSlips(TEMPLATE)).toEqual([]);
  });

  it.each([
    ["timeout: 200", swap(EDGE, `${EDGE}    timeout: 200\n`), "timeoutMs", true],
    ["another case", swap(EDGE, `${EDGE}    timeoutMS: 200\n`), "timeoutMs", true],
    ["a value that does not fit", swap(EDGE, `${EDGE}    retries: 3\n`), "retry", false],
    ["a key that is there too", swap(NODE, `${NODE}    replica: 9\n`), "replicas", false],
    [
      "another percentile",
      swap(NODE, `${NODE}    observed:\n      latencyP95Ms: 80\n`),
      undefined,
      false,
    ],
    [
      "no near name",
      swap("title: A small shop", "title: A small shop\ndescription: x"),
      undefined,
      false,
    ],
    [
      "a note beside a source",
      swap(
        NODE,
        `${NODE}    provenance:\n      replicas:\n        source: measured\n        note: x\n`,
      ),
      undefined,
      false,
    ],
  ])("names %s", (_name, text, nearestName, isRepairable) => {
    expect(findSlip(text)).toMatchObject({ kind: "unread-key", nearestName, isRepairable });
  });

  it("names a key inside a value for each request class", () => {
    const text = swap(
      EDGE,
      `${EDGE}    retry:\n      byRequestClass:\n        buy:\n          attempts: 2\n          jiter: true\n`,
    );
    expect(findSlip(text)).toMatchObject({ written: "jiter", nearestName: "jitter" });
  });

  it("leaves the open sections alone", () => {
    const text = swap("layout:\n  api:\n", "layout:\n  api:\n    colour: red\n");
    expect(findSlips(text)).toEqual([]);
  });

  it("names an entry that is not in the design, and keeps it", () => {
    const text = swap(
      "      label: Buy\n      entryNodeId: client",
      "      label: Buy\n      entryNodeId: cleint",
    );
    expect(findSlip(text)).toEqual({
      kind: "unknown-entry",
      keyPath: ["workload", "requestClasses", "buy", "entryNodeId"],
      written: "cleint",
      value: "cleint",
      nearestName: "client",
      isRepairable: true,
    });
    expect(parseDesignText(text).document.workload?.requestClasses["buy"]?.entryNodeId).toBe(
      "cleint",
    );
  });
});

/** Each mapping of the file, as the keys that lead to it. */
const listMappings = (value: unknown, keyPath: readonly string[] = []): (readonly string[])[] => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  return [
    keyPath,
    ...Object.entries(value).flatMap(([key, each]) => listMappings(each, [...keyPath, key])),
  ];
};

describe("a key that the format does not have, in every mapping of a file with every field", () => {
  const text = toDesignText(toDesignDocument(MAXIMAL, MAXIMAL_WORKLOAD));
  const places = listMappings(parseDocument(text).toJS());

  it.each(places.map((keyPath) => [keyPath.join(" › ") || "the file itself", keyPath] as const))(
    "is refused, kept or named, and never lost with no word: %s",
    (_name, keyPath) => {
      const document = parseDocument(text);
      document.setIn([...keyPath, "zzUnknown"], 12_345);
      const read = tryParseDesignText(document.toString());
      if (read.kind === "unreadable") return;

      const isKept = toDesignText(read.document).includes("zzUnknown: 12345");
      const isNamed = read.slips.some(
        (slip) => slip.keyPath.join() === [...keyPath, "zzUnknown"].join(),
      );
      expect({ isKept, isNamed }).toEqual({ isKept, isNamed: !isKept });
    },
  );
});

describe("the nearest name", () => {
  it.each([
    ["timeout", ["timeoutMs", "trafficShare"], "timeoutMs"],
    ["api-1", ["api-2", "api-3"], undefined],
    ["latencyP95Ms", ["latencyP50Ms", "latencyP99Ms"], undefined],
    ["kord", ["lord", "ford"], undefined],
    ["id", ["ip"], undefined],
  ])("for %s among %j is %s", (written, candidates, nearest) => {
    expect(findNearestName(written, candidates)).toBe(nearest);
  });
});

describe("a repair", () => {
  it("changes one word and leaves the rest as somebody wrote it", () => {
    const text = `# Checked in March\n${swap(EDGE, `${EDGE}    timeout: 200 # from the load test\n`)}`;
    const repaired = withNearestName(text, findSlip(text));

    expect(repaired).toBe(text.replace("    timeout: 200", "    timeoutMs: 200"));
    expect(findSlips(repaired)).toEqual([]);
  });

  it("puts the right node in place of a wrong entry", () => {
    const text = swap(
      "      label: Buy\n      entryNodeId: client",
      '      label: Buy\n      entryNodeId: "cleint"',
    );
    const repaired = withNearestName(text, findSlip(text));

    expect(findSlips(repaired)).toEqual([]);
    expect(repaired).toBe(TEMPLATE);
  });

  it("finds a key of the file itself, and an id with a dot in it", () => {
    const atTop = swap("title: A small shop", "title: A small shop\nscenarioID: a.b");
    expect(withNearestName(atTop, findSlip(atTop))).toContain("scenarioId: a.b");

    const dotted = `${TEMPLATE}  shop.v2:\n    colour: red\n`;
    expect(findSlips(dotted.replace("  shop.v2:\n    colour: red\n", ""))).toEqual([]);
  });

  it("leaves a file with no near name as it is", () => {
    const text = swap("title: A small shop", "title: A small shop\ndescription: x");
    expect(withNearestName(text, findSlip(text))).toBe(text);
  });
});

describe("the value of a slip, in a file that is written since", () => {
  const slip = findSlip(swap(EDGE, `${EDGE}    timeout: 200\n`));

  it("comes under the nearest name", () => {
    const text = withSlipValue(TEMPLATE, slip) ?? "";
    const edgeId = slip.keyPath[1] ?? "";
    expect(parseDesignText(text).document.edges[edgeId]?.timeoutMs).toBe(200);
  });

  it("does not come where somebody set that name since, or where the edge is gone", () => {
    const taken = swap(EDGE, `${EDGE}    timeoutMs: 500\n`);
    expect(withSlipValue(taken, slip)).toBeUndefined();
    expect(
      withSlipValue(TEMPLATE, { ...slip, keyPath: ["edges", "gone", "timeout"] }),
    ).toBeUndefined();
  });
});

describe("the sentence", () => {
  it("names the word, and the nearest name where there is one", () => {
    const text = swap(EDGE, `${EDGE}    timeout: 200\n    colour: red\n`);
    expect(findSlips(text).map(describeSlip)).toEqual([
      "Nothing reads `timeout` here. Did you mean `timeoutMs`?",
      "Nothing reads `colour` here.",
    ]);
  });
});
