import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import {
  readSdcNames,
  SDC_RENAMES,
  writeSdcNames,
  writeSdcPath,
} from "kzkt/design/format/sdc-renames";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { SdcRenameRow } from "kzkt/design/format/sdc-renames";

/**
 * The boundary between the names a design file keeps and the names the model uses.
 *
 * The shipped table has no rows yet, so the cases below drive the machinery with rows of their
 * own. Each later piece adds its rows to the table and its cases here.
 */

const GOLDEN = join(import.meta.dirname, "golden");

const goldenFiles = readdirSync(GOLDEN).filter((name) => name.endsWith(".design.yaml"));

const KEY_ROWS: readonly SdcRenameRow[] = [
  { where: ["nodes", "*"], from: "component", to: "componentId" },
  { where: ["nodes", "*", "params"], from: "rpsPerReplica", to: "replicaCapacityRps" },
];

const VALUE_ROW: readonly SdcRenameRow[] = [
  { where: ["edges", "*", "fallback"], key: "kind", values: { shed: "fail" } },
  { where: ["groups", "*"], key: "tags", values: { trust_zone: "trust-zone" } },
];

describe("every golden design file", () => {
  it("is not empty, so the cases below are not vacuous", () => {
    expect(goldenFiles).toHaveLength(7);
  });

  for (const name of goldenFiles) {
    it(`parses and writes back to the same bytes: ${name}`, () => {
      const text = readFileSync(join(GOLDEN, name), "utf8");
      const parsed = parseDesignText(text);

      const design = fromDesignDocument(parsed.document);

      expect(toDesignText(toDesignDocument(design, toWorkload(parsed.document)))).toBe(text);
    });
  }
});

describe("the read side", () => {
  it("moves a key to its model name and leaves the key order alone", () => {
    const file = { nodes: { api: { id: "api", component: "net.api", replicas: 2 } } };

    const model = readSdcNames(file, KEY_ROWS);

    expect(model).toEqual({ nodes: { api: { id: "api", componentId: "net.api", replicas: 2 } } });
    expect(Object.keys((model as typeof file).nodes.api)).toEqual([
      "id",
      "componentId",
      "replicas",
    ]);
  });

  it("keeps the file's value when the file holds both keys", () => {
    const file = { nodes: { api: { component: "from-the-file", componentId: "unknown-key" } } };

    expect(readSdcNames(file, KEY_ROWS)).toEqual({
      nodes: { api: { componentId: "from-the-file" } },
    });
  });

  it("reaches every key of a mapping with *, and skips a holder that is not there", () => {
    const file = { nodes: { a: { params: { rpsPerReplica: 5 } }, b: {}, c: { params: 7 } } };

    expect(readSdcNames(file, KEY_ROWS)).toEqual({
      nodes: { a: { params: { replicaCapacityRps: 5 } }, b: {}, c: { params: 7 } },
    });
  });

  it("maps a string value and each string of an array", () => {
    const file = {
      edges: { e: { fallback: { kind: "shed" } } },
      groups: { g: { tags: ["trust_zone", "ownership"] } },
    };

    expect(readSdcNames(file, VALUE_ROW)).toEqual({
      edges: { e: { fallback: { kind: "fail" } } },
      groups: { g: { tags: ["trust-zone", "ownership"] } },
    });
  });

  it("does not change its input", () => {
    const file = { nodes: { api: { component: "net.api" } } };

    readSdcNames(file, KEY_ROWS);

    expect(file).toEqual({ nodes: { api: { component: "net.api" } } });
  });
});

describe("the write side", () => {
  it("undoes the read side for keys and for values", () => {
    const rows = [...KEY_ROWS, ...VALUE_ROW];
    const file = {
      nodes: { api: { id: "api", component: "net.api", params: { rpsPerReplica: 5 } } },
      edges: { e: { fallback: { kind: "shed" } } },
      groups: { g: { tags: ["trust_zone"] } },
    };

    expect(writeSdcNames(readSdcNames(file, rows), rows)).toEqual(file);
  });

  it("undoes rows in reverse order, so a row's `where` can use the names above it", () => {
    const rows: readonly SdcRenameRow[] = [
      { where: ["nodes", "*"], from: "provenance", to: "sources" },
      { where: ["nodes", "*", "sources"], from: "rps", to: "rate" },
    ];
    const file = { nodes: { api: { provenance: { rps: 1 } } } };

    const model = readSdcNames(file, rows);

    expect(model).toEqual({ nodes: { api: { sources: { rate: 1 } } } });
    expect(writeSdcNames(model, rows)).toEqual(file);
  });

  it("leaves a value that the row does not name as it is", () => {
    const model = { edges: { e: { fallback: { kind: "stale-cache" } } } };

    expect(writeSdcNames(model, VALUE_ROW)).toEqual(model);
  });
});

describe("the rows of the shipped table", () => {
  const FILE = [
    "schema: sdc/design@7",
    "title: One",
    "nodes:",
    "  api:",
    "    component: compute.app_server",
    "    replicas: 1",
    "    provenance:",
    "      component:",
    "        source: assumed",
    "edges: {}",
    "",
  ].join("\n");

  it("reads `component` as `componentId` on a node and on its provenance", () => {
    const { document } = parseDesignText(FILE);

    expect(document.nodes["api"]).toMatchObject({
      componentId: "app-server",
      provenance: { componentId: { source: "assumed" } },
    });
    expect(document.nodes["api"]).not.toHaveProperty("component");
  });

  it("writes the file's key back, in the place it was", () => {
    const { document } = parseDesignText(FILE);
    const written = toDesignText(toDesignDocument(fromDesignDocument(document), undefined));

    expect(written).toContain("    component: compute.app_server\n    replicas: 1\n");
    expect(written).toContain("      component:\n        source: assumed\n");
    expect(written).not.toContain("componentId");
  });

  it("keeps the file's value when the file holds the model's key too", () => {
    const both = FILE.replace(
      "    component: compute.app_server\n",
      "    component: compute.app_server\n    componentId: load-balancer\n",
    );

    expect(parseDesignText(both).document.nodes["api"]?.componentId).toBe("app-server");
  });

  it("names the file's key when the value under it is wrong", () => {
    const wrong = FILE.replace("component: compute.app_server", "component: 5");

    expect(() => parseDesignText(wrong)).toThrow(/^nodes\.api\.component\b/);
  });
});

describe("the capacity key of a node", () => {
  it("is replicaCapacityRps in the model, in params and in provenance, and rpsPerReplica in the file", () => {
    const file = {
      nodes: {
        api: {
          params: { rpsPerReplica: 800, errorRate: 0.1 },
          provenance: { rpsPerReplica: { source: "measured" } },
        },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      nodes: {
        api: {
          params: { replicaCapacityRps: 800, errorRate: 0.1 },
          provenance: { replicaCapacityRps: { source: "measured" } },
        },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });

  it("keeps the order of the params, so the file keeps its bytes", () => {
    const model = readSdcNames({ nodes: { api: { params: { a: 1, rpsPerReplica: 2, z: 3 } } } });

    expect(Object.keys((model as { nodes: { api: { params: object } } }).nodes.api.params)).toEqual(
      ["a", "replicaCapacityRps", "z"],
    );
  });
});

describe("the queue key of a node", () => {
  it("is queueCapacity in the model and queueDepth in the file, in params and in provenance", () => {
    const file = {
      nodes: {
        queue: {
          params: { queueDepth: 100 },
          provenance: { queueDepth: { source: "stated" } },
        },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      nodes: {
        queue: {
          params: { queueCapacity: 100 },
          provenance: { queueCapacity: { source: "stated" } },
        },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the shard key of a node", () => {
  it("is shards in the model and shardCount in the file, in params and in provenance", () => {
    const file = {
      nodes: {
        db: { params: { shardCount: 8 }, provenance: { shardCount: { source: "stated" } } },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      nodes: { db: { params: { shards: 8 }, provenance: { shards: { source: "stated" } } } },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the observed figures of a node", () => {
  it("name the quantile and the count in the model, and keep the short names in the file", () => {
    const file = {
      nodes: {
        api: {
          observed: { rps: 90, p50Ms: 12, p50LowMs: 10, p50HighMs: 14, p99Ms: 40, requests: 300 },
        },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      nodes: {
        api: {
          observed: {
            rps: 90,
            latencyP50Ms: 12,
            latencyP50LowMs: 10,
            latencyP50HighMs: 14,
            latencyP99Ms: 40,
            requestCount: 300,
          },
        },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the ends of an edge", () => {
  it("name the node by nodeId in the model and by node in the file, and keep the port", () => {
    const file = {
      edges: { e1: { from: { node: "web", port: "out" }, to: { node: "db" } } },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      edges: { e1: { from: { nodeId: "web", port: "out" }, to: { nodeId: "db" } } },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the traffic share of an edge", () => {
  it("is trafficShare in the model and share in the file, and a request class keeps its own share", () => {
    const file = {
      edges: { e1: { share: { default: 0.4 } } },
      workload: { segments: { read: { rate: { share: 0.5 } } } },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      edges: { e1: { trafficShare: { default: 0.4 } } },
      workload: { requestClasses: { read: { traffic: { share: 0.5 } } } },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the per-class values of an edge", () => {
  it("are keyed byRequestClass in the model and bySegment in the file, for each field that has them", () => {
    const wrapper = { bySegment: { read: 1, write: 2 }, default: 1 };
    const file = {
      edges: {
        e1: { fanout: wrapper, share: wrapper, timeoutMs: wrapper, retry: wrapper },
      },
    };
    const model = readSdcNames(file);
    const renamed = { byRequestClass: { read: 1, write: 2 }, default: 1 };

    expect(model).toEqual({
      edges: {
        e1: { fanout: renamed, trafficShare: renamed, timeoutMs: renamed, retry: renamed },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });

  it("leaves a plain number alone", () => {
    const file = { edges: { e1: { fanout: 3, timeoutMs: 200 } } };

    expect(readSdcNames(file)).toEqual(file);
  });
});

describe("the retry budget of an edge", () => {
  it("is budgetShare in the model and budget in the file, whether the retry is one policy or one for each class", () => {
    const file = {
      edges: {
        one: { retry: { attempts: 3, budget: 0.1 } },
        many: {
          retry: {
            bySegment: { write: { attempts: 2, budget: 0.2 } },
            default: { attempts: 1, budget: 0.05 },
          },
        },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      edges: {
        one: { retry: { attempts: 3, budgetShare: 0.1 } },
        many: {
          retry: {
            byRequestClass: { write: { attempts: 2, budgetShare: 0.2 } },
            default: { attempts: 1, budgetShare: 0.05 },
          },
        },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the circuit breaker of an edge", () => {
  it("is openShare and errorRateThreshold in the model, and openFraction and errorThreshold in the file", () => {
    const file = { edges: { e1: { circuitBreaker: { errorThreshold: 0.5, openFraction: 0.2 } } } };
    const model = readSdcNames(file);

    expect(model).toEqual({
      edges: { e1: { circuitBreaker: { errorRateThreshold: 0.5, openShare: 0.2 } } },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the members of a group", () => {
  it("are childIds and parentId in the model, and children and parent in the file", () => {
    const file = { groups: { g1: { label: "Edge", children: ["web", "api"], parent: "g0" } } };
    const model = readSdcNames(file);

    expect(model).toEqual({
      groups: { g1: { label: "Edge", childIds: ["web", "api"], parentId: "g0" } },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the request classes of a workload", () => {
  it("are requestClasses in the workload and in each profile, and segments in the file", () => {
    const file = {
      workload: {
        rps: 100,
        segments: { read: { rate: { share: 1 } } },
        profiles: { peak: { rps: 400, segments: { read: { rate: { share: 1 } } } } },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      workload: {
        rps: 100,
        requestClasses: { read: { traffic: { share: 1 } } },
        profiles: { peak: { rps: 400, requestClasses: { read: { traffic: { share: 1 } } } } },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the entry node of a request class", () => {
  it("is entryNodeId in a class and in a profile override, and source in the file; provenance keeps source", () => {
    const file = {
      nodes: { a: { provenance: { replicas: { source: "assumed" } } } },
      workload: {
        rps: 10,
        segments: { read: { source: "client", rate: { share: 1 } } },
        profiles: { peak: { rps: 40, segments: { read: { source: "gateway" } } } },
        provenance: { rps: { source: "stated" } },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      nodes: { a: { provenance: { replicas: { source: "assumed" } } } },
      workload: {
        rps: 10,
        requestClasses: { read: { entryNodeId: "client", traffic: { share: 1 } } },
        profiles: { peak: { rps: 40, requestClasses: { read: { entryNodeId: "gateway" } } } },
        provenance: { rps: { source: "stated" } },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the traffic of a request class", () => {
  it("is traffic in a class and in a profile override, and rate in the file, with share and rps inside kept", () => {
    const file = {
      workload: {
        rps: 10,
        segments: { read: { rate: { share: 1 } }, batch: { rate: { rps: 50 } } },
        profiles: { peak: { rps: 40, segments: { read: { rate: { share: 0.5 } } } } },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      workload: {
        rps: 10,
        requestClasses: { read: { traffic: { share: 1 } }, batch: { traffic: { rps: 50 } } },
        profiles: { peak: { rps: 40, requestClasses: { read: { traffic: { share: 0.5 } } } } },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the waypoints of a route", () => {
  it("are waypoints in the model and via in the file", () => {
    const file = { routes: { e1: { from: { side: "left" }, via: [{ x: 1, y: 2 }] } } };
    const model = readSdcNames(file);

    expect(model).toEqual({
      routes: { e1: { from: { side: "left" }, waypoints: [{ x: 1, y: 2 }] } },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the fallback of an edge", () => {
  it("names its three behaviours in the model with hyphens and fail, and keeps the file's words", () => {
    const file = {
      edges: {
        a: { fallback: "stale_cache" },
        b: { fallback: "default_value" },
        c: { fallback: "shed" },
        d: { fallback: "none" },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      edges: {
        a: { fallback: "stale-cache" },
        b: { fallback: "default-value" },
        c: { fallback: "fail" },
        d: { fallback: "none" },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the trust zone tag of a group", () => {
  it("is trust-zone in the model and trust_zone in the file, and ownership keeps its name", () => {
    const file = { groups: { g: { tags: ["ownership", "trust_zone"] } } };
    const model = readSdcNames(file);

    expect(model).toEqual({ groups: { g: { tags: ["ownership", "trust-zone"] } } });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the partitioning strategy of a nosql store", () => {
  it("is round-robin in the model and round_robin in the file, for a nosql store only", () => {
    const file = {
      nodes: {
        db: { component: "storage.nosql", params: { strategy: "round_robin" } },
        other: { component: "net.load_balancer", params: { strategy: "round_robin" } },
      },
    };
    const model = readSdcNames(file);

    expect(model).toEqual({
      nodes: {
        db: { componentId: "nosql-store", params: { strategy: "round-robin" } },
        other: { componentId: "load-balancer", params: { strategy: "round_robin" } },
      },
    });
    expect(writeSdcNames(model)).toEqual(file);
  });
});

describe("the ids of the components", () => {
  const idRow = SDC_RENAMES.find((row) => "key" in row && row.key === "componentId");
  const fileToModel = idRow !== undefined && "values" in idRow ? idRow.values : {};

  it("names each registry component once, and no id twice", () => {
    expect(Object.values(fileToModel).sort()).toEqual([...COMPONENT_REGISTRY.keys()].sort());
    expect(new Set(Object.keys(fileToModel)).size).toBe(Object.keys(fileToModel).length);
  });

  it("keeps the id of a file that no registry component has, so integrity can name it", () => {
    const file = { nodes: { api: { component: "storage.future" } } };
    const model = readSdcNames(file);

    expect(model).toEqual({ nodes: { api: { componentId: "storage.future" } } });
    expect(writeSdcNames(model)).toEqual(file);
  });

  it("reads an old id as the new one and writes it back", () => {
    const model = readSdcNames({ nodes: { api: { component: "cache.redis" } } });

    expect(model).toEqual({ nodes: { api: { componentId: "cache" } } });
    expect(writeSdcNames(model)).toEqual({ nodes: { api: { component: "cache.redis" } } });
  });
});

describe("a path into the model, named as the file spells it", () => {
  const rows: readonly SdcRenameRow[] = [
    { where: ["nodes", "*"], from: "component", to: "componentId" },
    { where: ["nodes", "*"], from: "provenance", to: "sources" },
    { where: ["nodes", "*", "sources"], from: "rps", to: "rate" },
  ];

  it("names a renamed key as the file holds it", () => {
    expect(writeSdcPath(["nodes", "api", "componentId"], rows)).toEqual([
      "nodes",
      "api",
      "component",
    ]);
  });

  it("undoes a row whose `where` uses the names above it", () => {
    expect(writeSdcPath(["nodes", "api", "sources", "rate"], rows)).toEqual([
      "nodes",
      "api",
      "provenance",
      "rps",
    ]);
  });

  it("leaves a path with no renamed key as it is", () => {
    expect(writeSdcPath(["nodes", "api", "replicas"], rows)).toEqual(["nodes", "api", "replicas"]);
    expect(writeSdcPath(["edges", "e", "componentId"], rows)).toEqual([
      "edges",
      "e",
      "componentId",
    ]);
    expect(writeSdcPath(["nodes", 0, "componentId"], rows)).toEqual(["nodes", 0, "componentId"]);
  });

  it("names the key of an unrenamed field in the error of a file", () => {
    const text = readFileSync(join(GOLDEN, "checkout.fan-out.design.yaml"), "utf8").replace(
      /^( {4}replicas: )\d+$/m,
      "$1many",
    );

    expect(() => parseDesignText(text)).toThrow(/^nodes\.[^.]+\.replicas/);
  });
});
