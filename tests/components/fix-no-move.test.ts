import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { buildNoMoveNote } from "@/components/canvas/fix-no-move";

import type { Design } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

const components = buildComponentRegistry();

const timeout: Command = { op: "patchEdge", edgeId: "client-api", patch: { timeoutMs: 100 } };

/** A full store behind a call that nobody waits for: it refuses requests, and the design fails none. */
const solveFullStoreBehindAsync = () => {
  const design: Design = {
    title: "A store behind an async call",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 40 },
      { id: "store", componentId: "sql-store", replicas: 1 },
    ],
    edges: [
      {
        id: "client-api",
        from: { nodeId: "client" },
        to: { nodeId: "api" },
        mode: "sync",
        fanout: 1,
      },
      {
        id: "api-store",
        from: { nodeId: "api" },
        to: { nodeId: "store" },
        mode: "async",
        fanout: 1,
      },
    ],
  };
  const workload = { ...buildDefaultWorkload("client"), rps: 9000 };
  return solve({ design, workload, registryVersion: "test", trafficFactor: 1 }, { components });
};

describe("the note of a fix that moves no figure", () => {
  it("names the limit and no errors where the full node fails no request of the design", () => {
    const note = buildNoMoveNote({ command: timeout, after: solveFullStoreBehindAsync() });

    expect(note).toEqual({
      lead: "No figure changes at this traffic. A timeout puts an end to a wait, and here no call waits that long.",
      limitNodeId: "store",
    });
  });

  it("says only that no figure changes, for a fix that is not a timeout", () => {
    const replicas: Command = { op: "setReplicas", nodeId: "api", replicas: 41 };

    expect(buildNoMoveNote({ command: replicas, after: solveFullStoreBehindAsync() }).lead).toBe(
      "No figure changes at this traffic.",
    );
  });
});
