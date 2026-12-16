import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload, toWriteRequestClassIds } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { findWriteLimitNote, type WriteLimitNote } from "@/components/canvas/write-limit";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const REGISTRY = buildComponentRegistry();

const READS_AND_WRITES: WorkloadInput = {
  rps: 2000,
  requestClasses: [
    { id: "read", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 0.5 } },
    { id: "write", label: "Writes", entryNodeId: "client", kind: "write", traffic: { share: 0.5 } },
  ],
};

const designWithStore = (store: NodeInstance): Design => ({
  title: "One store",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 4 },
    store,
  ],
  edges: [
    {
      id: "client-api",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: 1,
    },
    { id: "api-store", from: { nodeId: "api" }, to: { nodeId: store.id }, mode: "sync", fanout: 1 },
  ],
});

const noteFor = (store: NodeInstance, workload: WorkloadInput): WriteLimitNote | undefined => {
  const design = designWithStore(store);
  const solution = solve(
    { design, workload, registryVersion: "test", trafficFactor: 1 },
    { components: REGISTRY },
  );
  return findWriteLimitNote(store.id, design, solution, toWriteRequestClassIds(workload), REGISTRY);
};

const shardsHelpOf = (componentId: string): string | undefined =>
  REGISTRY.get(componentId)?.params.find((param) => param.key === "shards")?.help;

describe("findWriteLimitNote", () => {
  it("says what more replicas and more shards each do, with the store's own help for its shards, when writes reach a replicated store", () => {
    const note = noteFor(
      { id: "kv", componentId: "keyvalue-store", replicas: 2 },
      READS_AND_WRITES,
    );

    expect(note?.replicas).toEqual({
      lever: "More replicas",
      effect: "spread its reads, not its writes: every replica applies every write.",
    });
    expect(note?.shards).toEqual({
      lever: "More shards",
      effect: "spread its writes.",
      help: { label: "Shards", help: shardsHelpOf("keyvalue-store") ?? "no help" },
    });
  });

  it("says nothing when no write reaches the store", () => {
    expect(
      noteFor(
        { id: "kv", componentId: "keyvalue-store", replicas: 2 },
        buildDefaultWorkload("client"),
      ),
    ).toBeUndefined();
  });

  it("says nothing while the store has fewer replicas than shards, because a replica then adds writes", () => {
    expect(
      noteFor(
        { id: "kv", componentId: "keyvalue-store", replicas: 2, params: { shards: 4 } },
        READS_AND_WRITES,
      ),
    ).toBeUndefined();
  });

  it("says what more replicas do, and nothing of shards, for a store with no shards to set", () => {
    expect(noteFor({ id: "db", componentId: "sql-store", replicas: 2 }, READS_AND_WRITES)).toEqual({
      replicas: {
        lever: "More replicas",
        effect: "spread its reads, not its writes: every replica applies every write.",
      },
      shards: undefined,
    });
  });

  it("says nothing for a node that is not a datastore", () => {
    const design = designWithStore({ id: "kv", componentId: "keyvalue-store", replicas: 2 });
    const solution = solve(
      { design, workload: READS_AND_WRITES, registryVersion: "test", trafficFactor: 1 },
      { components: REGISTRY },
    );
    expect(
      findWriteLimitNote(
        "api",
        design,
        solution,
        toWriteRequestClassIds(READS_AND_WRITES),
        REGISTRY,
      ),
    ).toBeUndefined();
  });
});
