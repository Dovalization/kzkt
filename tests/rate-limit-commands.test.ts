import { applyCommand } from "kzkt/design/commands";
import { fromDesignDocument, toDesignDocument } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";

const api = (extra: Partial<NodeInstance> = {}): NodeInstance => ({
  id: "api",
  componentId: "api-gateway",
  replicas: 2,
  ...extra,
});

const design = (node: NodeInstance = api()): Design => ({
  title: "Checkout",
  nodes: [{ id: "client", componentId: "client", replicas: 1 }, node],
  edges: [
    { id: "entry", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
  ],
});

const nodeOf = (changed: Design): NodeInstance | undefined =>
  changed.nodes.find((node) => node.id === "api");

const throughFile = (written: Design): Design =>
  fromDesignDocument(parseDesignText(toDesignText(toDesignDocument(written))).document);

describe("setRateLimit and unsetRateLimit", () => {
  it("write the limit, and remove the source of the old one (ADR-040)", () => {
    const measured = design(
      api({ rateLimitRps: 100, provenance: { rateLimitRps: { source: "measured" } } }),
    );
    const changed = applyCommand(measured, {
      op: "setRateLimit",
      nodeId: "api",
      rateLimitRps: 250,
    }).design;

    expect(nodeOf(changed)?.rateLimitRps).toBe(250);
    expect(nodeOf(changed)?.provenance).toBeUndefined();
  });

  it("remove the key, so a node with no limit writes none", () => {
    const changed = applyCommand(design(api({ rateLimitRps: 100 })), {
      op: "unsetRateLimit",
      nodeId: "api",
    }).design;

    expect(nodeOf(changed)).toEqual(api());
    expect(toDesignText(toDesignDocument(changed))).not.toContain("rateLimitRps");
  });
});

describe("rateLimitRps in a file", () => {
  it("keeps the bare form", () => {
    expect(nodeOf(throughFile(design(api({ rateLimitRps: 100 }))))?.rateLimitRps).toBe(100);
  });

  it("keeps a limit for each request class, with a key that no workload declares", () => {
    const perClass = { byRequestClass: { checkout: 100, browsing: 2000 }, default: 500 };
    expect(nodeOf(throughFile(design(api({ rateLimitRps: perClass }))))?.rateLimitRps).toEqual(
      perClass,
    );
  });

  it("refuses a negative limit when it parses the file", () => {
    const text = toDesignText(toDesignDocument(design(api({ rateLimitRps: 100 })))).replace(
      "rateLimitRps: 100",
      "rateLimitRps: -1",
    );
    expect(() => parseDesignText(text)).toThrow();
  });
});
