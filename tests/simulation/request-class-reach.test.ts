import { buildRequestClassReach } from "kzkt/simulation/request-class-reach";
import { describe, expect, it } from "vitest";

import type { Edge } from "kzkt/design/design";

const edge = (from: string, to: string, carries?: string[]): Edge => ({
  id: `${from}-${to}`,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...(carries ? { carries } : {}),
});

const REQUEST_CLASSES = [
  { id: "read", entryNodeId: "client" },
  { id: "write", entryNodeId: "client" },
  { id: "job", entryNodeId: "worker" },
];

const classesAt = (edges: Edge[], nodeId: string): string[] =>
  [...(buildRequestClassReach(edges, REQUEST_CLASSES).get(nodeId) ?? [])].sort();

describe("the request classes that can reach a node", () => {
  it("are the classes that enter there", () => {
    expect(classesAt([], "client")).toEqual(["read", "write"]);
    expect(classesAt([], "worker")).toEqual(["job"]);
  });

  it("follow every edge that names no carries", () => {
    const edges = [edge("client", "api"), edge("api", "db")];

    expect(classesAt(edges, "db")).toEqual(["read", "write"]);
  });

  it("stop at an edge that does not carry them, and everything below it", () => {
    const edges = [edge("client", "api", ["read"]), edge("api", "db")];

    expect(classesAt(edges, "api")).toEqual(["read"]);
    expect(classesAt(edges, "db")).toEqual(["read"]);
  });

  it("arrive through any edge that carries them", () => {
    const edges = [
      edge("client", "cache", ["read"]),
      edge("client", "api", ["write"]),
      edge("cache", "db"),
      edge("api", "db"),
      edge("worker", "db"),
    ];

    expect(classesAt(edges, "db")).toEqual(["job", "read", "write"]);
  });

  it("go round a cycle and end", () => {
    const edges = [edge("client", "a"), edge("a", "b"), edge("b", "a")];

    expect(classesAt(edges, "b")).toEqual(["read", "write"]);
  });

  it("leave a node nothing reaches out of the map", () => {
    expect(buildRequestClassReach([edge("api", "db")], REQUEST_CLASSES).has("db")).toBe(false);
  });
});
