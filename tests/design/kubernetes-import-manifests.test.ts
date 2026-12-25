import { toCanonicalDesignForm } from "kzkt/design/canonical-form";
import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { assertDesignIntegrity } from "kzkt/design/integrity";
import { importManifests } from "kzkt/design/kubernetes-import/import-manifests";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";

/**
 * `importManifests`, Phase 8 step 3. The property that matters most
 * throughout is invariant 6: whatever this produces has to run, without
 * edits, the same way `buildSeedDesign`'s output always has — so most cases
 * here solve the result rather than only inspecting its shape.
 */

const COMPONENTS = buildComponentRegistry();

/** A fresh, deterministic id sequence, called once per test — so one test's
 *  id count can never shift another's expectations. */
const createIdFactory = (prefix = "id"): (() => string) => {
  const counter = { value: 0 };
  return () => {
    counter.value += 1;
    return `${prefix}-${String(counter.value)}`;
  };
};

const nodeByLabel = (design: Design, label: string): NodeInstance | undefined =>
  design.nodes.find((node) => node.label === label);

const CHECKOUT_API = `
kind: Deployment
metadata:
  name: checkout-api
  labels:
    app: checkout-api
spec:
  replicas: 4
  template:
    metadata:
      labels:
        app: checkout-api
    spec:
      containers:
        - name: checkout-api
          image: example/checkout-api:1.0
          env:
            - name: ORDERS_DB_HOST
              value: orders-db
`;

const ORDERS_DB = `
kind: StatefulSet
metadata:
  name: orders-db
spec:
  replicas: 3
  template:
    metadata:
      labels:
        app: orders-db
    spec:
      containers:
        - name: orders-db
          image: postgres:16
`;

const ORDERS_DB_SERVICE = `
kind: Service
metadata:
  name: orders-db
spec:
  selector:
    app: orders-db
`;

const CLEAN_BUNDLE = [CHECKOUT_API, ORDERS_DB, ORDERS_DB_SERVICE].join("\n---\n");

describe("importManifests", () => {
  it("builds a design that passes integrity and solves without edits", () => {
    const { design } = importManifests(createIdFactory(), CLEAN_BUNDLE);

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
    expect(() => {
      solve(
        { design, workload, registryVersion: "test", trafficFactor: 1 },
        { components: COMPONENTS },
      );
    }).not.toThrow();
  });

  it("places a client, the app server and the store, connected in the right order", () => {
    const { design } = importManifests(createIdFactory(), CLEAN_BUNDLE);

    const app = nodeByLabel(design, "checkout-api");
    const db = nodeByLabel(design, "orders-db");
    expect(app?.componentId).toBe("app-server");
    expect(db?.componentId).toBe("sql-store");

    const clientId = design.nodes.find((node) => node.componentId === "client")?.id;
    expect(design.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: { nodeId: clientId }, to: { nodeId: app?.id } }),
        expect.objectContaining({ from: { nodeId: app?.id }, to: { nodeId: db?.id } }),
      ]),
    );
    expect(design.edges).toHaveLength(2);
  });

  it("reads replicas from the manifest (O1.1)", () => {
    const { design } = importManifests(createIdFactory(), CLEAN_BUNDLE);

    expect(nodeByLabel(design, "checkout-api")?.replicas).toBe(4);
    expect(nodeByLabel(design, "orders-db")?.replicas).toBe(3);
  });

  it("defaults replicas to 1 when a manifest omits it, Kubernetes' own default", () => {
    const noReplicas = CHECKOUT_API.replace("  replicas: 4\n", "");
    const { design } = importManifests(createIdFactory(), [noReplicas, ORDERS_DB].join("\n---\n"));

    expect(nodeByLabel(design, "checkout-api")?.replicas).toBe(1);
  });

  it("records derived provenance on the replica count, and no clock with it", () => {
    const { design } = importManifests(createIdFactory(), CLEAN_BUNDLE);

    // `derived` rather than `measured`: a replica count read off a manifest is
    // what someone declared, not what anyone observed running.
    expect(nodeByLabel(design, "checkout-api")?.provenance?.replicas).toEqual({
      source: "derived",
    });
    expect(nodeByLabel(design, "orders-db")?.provenance).toEqual({
      replicas: { source: "derived" },
    });
  });

  it("skips and reports a workload it cannot map, without breaking the rest of the import", () => {
    const unmappable = ORDERS_DB.replace("image: postgres:16", "image: example/custom-thing:1.0");
    const { design, skipped } = importManifests(
      createIdFactory(),
      [CHECKOUT_API, unmappable, ORDERS_DB_SERVICE].join("\n---\n"),
    );

    expect(skipped).toEqual([
      { label: "StatefulSet/orders-db", reason: expect.stringMatching(/no component/i) },
    ]);
    expect(nodeByLabel(design, "orders-db")).toBeUndefined();
    // The edge that would have named it is dropped too — it cannot point at
    // a node that was never created.
    expect(design.edges.some((edge) => edge.to.nodeId === "orders-db")).toBe(false);

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
  });

  it("puts the workload an Ingress names behind a load balancer, over the in-degree fallback", () => {
    const ingress = `
kind: Ingress
metadata:
  name: checkout-ingress
spec:
  rules:
    - host: checkout.example.com
      http:
        paths:
          - backend:
              service:
                name: orders-db
`;
    // orders-db has no caller in this bundle and would be an entry point by
    // the fallback too — the point is that the Ingress signal is what wins,
    // not merely that it agrees.
    const { design } = importManifests(
      createIdFactory(),
      [ORDERS_DB, ORDERS_DB_SERVICE, ingress].join("\n---\n"),
    );

    expect(edgeBetween(design, "checkout-ingress", "orders-db")).toBeDefined();
    const clientId = design.nodes.find((node) => node.componentId === "client")?.id;
    const balancer = nodeByLabel(design, "checkout-ingress");
    expect(design.edges).toContainEqual(
      expect.objectContaining({ from: { nodeId: clientId }, to: { nodeId: balancer?.id } }),
    );
  });

  it("reads an Ingress rule that names a host and states no path", () => {
    const ingress = `
kind: Ingress
metadata:
  name: checkout-ingress
spec:
  rules:
    - host: checkout.example.com
`;
    const { design } = importManifests(
      createIdFactory(),
      [ORDERS_DB, ORDERS_DB_SERVICE, ingress].join("\n---\n"),
    );

    expect(nodeByLabel(design, "orders-db")).toBeDefined();
  });

  it("stays valid and simulable with no Service anywhere in the set — topology-only, invariant 6", () => {
    // Two recognized workloads and no Service, no Ingress, no env var
    // naming either — nothing here can be connected to anything else. The
    // client enters at one of them, and the other is a node with no traffic,
    // which invariant 6 still requires to be a runnable design.
    const reportingWorker = `
kind: Deployment
metadata:
  name: reporting-worker
  labels:
    app: reporting-worker
spec:
  replicas: 2
  template:
    metadata:
      labels:
        app: reporting-worker
    spec:
      containers:
        - name: reporting-worker
          image: example/reporting-worker:1.0
`;
    const billingWorker = `
kind: Deployment
metadata:
  name: billing-worker
  labels:
    app: billing-worker
spec:
  replicas: 1
  template:
    metadata:
      labels:
        app: billing-worker
    spec:
      containers:
        - name: billing-worker
          image: example/billing-worker:1.0
`;
    const { design } = importManifests(
      createIdFactory(),
      [reportingWorker, billingWorker].join("\n---\n"),
    );

    expect(design.nodes).toHaveLength(3); // client + the two workers
    // One front door (A50): the first of the two, and nothing between them.
    expect(design.edges).toEqual([
      expect.objectContaining({
        from: { nodeId: design.nodes[0]?.id },
        to: { nodeId: nodeByLabel(design, "reporting-worker")?.id },
      }),
    ]);

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
    expect(() => {
      solve(
        { design, workload, registryVersion: "test", trafficFactor: 1 },
        { components: COMPONENTS },
      );
    }).not.toThrow();
  });

  it("degrades to a lone client node on input with nothing this importer recognizes", () => {
    const { design, skipped } = importManifests(createIdFactory(), "not a manifest at all: {{{");

    expect(design.nodes).toHaveLength(1);
    expect(design.nodes[0]?.componentId).toBe("client");
    expect(design.edges).toEqual([]);
    expect(skipped).toEqual([]);
    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
  });

  it("is deterministic given the same id sequence, with no clock to hold still", () => {
    const first = importManifests(createIdFactory("x"), CLEAN_BUNDLE);
    const second = importManifests(createIdFactory("x"), CLEAN_BUNDLE);

    expect(first.design.nodes).toEqual(second.design.nodes);
    expect(first.design.edges).toEqual(second.design.edges);

    // The canonical form is the assertion that matters, and the one that used to
    // fail: `Provenance` carried the import's own wall clock, so two imports of
    // one bundle compared as different designs and missed the solve cache. This
    // is what a reintroduced clock would break.
    expect(toCanonicalDesignForm(first.design)).toBe(toCanonicalDesignForm(second.design));
  });
});

/** A Deployment with a team's own image, and the Service in front of it. */
const service = (name: string, env: Record<string, string> = {}, image = `example/${name}:1.0`) => `
kind: Deployment
metadata:
  name: ${name}
spec:
  replicas: 1
  template:
    metadata:
      labels:
        app: ${name}
    spec:
      containers:
        - name: ${name}
          image: ${image}
          env: ${JSON.stringify(Object.entries(env).map(([key, value]) => ({ name: key, value })))}
---
kind: Service
metadata:
  name: ${name}
spec:
  selector:
    app: ${name}
`;

const ingressTo = (name: string) => `
kind: Ingress
metadata:
  name: public
spec:
  rules:
    - http:
        paths:
          - backend:
              service:
                name: ${name}
`;

const imported = (...documents: string[]): Design =>
  importManifests(createIdFactory(), documents.join("\n---\n")).design;

const edgeBetween = (design: Design, fromLabel: string, toLabel: string) => {
  const from = nodeByLabel(design, fromLabel);
  const to = nodeByLabel(design, toLabel);
  return design.edges.find((edge) => edge.from.nodeId === from?.id && edge.to.nodeId === to?.id);
};

describe("importManifests marks each guess (A52, A53, ADR-040)", () => {
  it("marks the component of a Deployment with an unknown image as assumed", () => {
    const design = imported(service("checkout"));

    expect(nodeByLabel(design, "checkout")).toMatchObject({
      componentId: "app-server",
      provenance: { componentId: { source: "assumed" }, replicas: { source: "derived" } },
    });
  });

  it("puts no mark on a component that the image names", () => {
    const design = imported(service("sessions", {}, "valkey/valkey:9"));

    expect(nodeByLabel(design, "sessions")?.componentId).toBe("cache");
    expect(nodeByLabel(design, "sessions")?.provenance).toEqual({
      replicas: { source: "derived" },
    });
  });

  it("marks the component where the image has a product only in its name, and not where it is one", () => {
    const read = (image: string) =>
      importManifests(
        createIdFactory(),
        ORDERS_DB.replace("image: postgres:16", `image: ${image}`),
      ).design.nodes.find(({ componentId }) => componentId === "sql-store")?.provenance;

    expect(read("postgres:16")).toEqual({ replicas: { source: "derived" } });
    expect(read("example/postgres-exporter:1")).toEqual({
      componentId: { source: "assumed" },
      replicas: { source: "derived" },
    });
  });

  it("makes a call between two services synchronous, and marks the mode as assumed", () => {
    const design = imported(service("frontend", { CART_ADDR: "cart:8080" }), service("cart"));

    expect(edgeBetween(design, "frontend", "cart")).toMatchObject({
      mode: "sync",
      provenance: { mode: { source: "assumed" } },
    });
  });

  it("puts no mark on a call to a store", () => {
    const design = imported(
      service("cart", { VALKEY_ADDR: "sessions:6379" }),
      service("sessions", {}, "valkey/valkey:9"),
    );
    const edge = edgeBetween(design, "cart", "sessions");

    expect(edge?.mode).toBe("sync");
    expect(edge).not.toHaveProperty("provenance");
  });

  it("makes a workload that has a caller publish to the broker that it names", () => {
    const design = imported(
      service("frontend", { CHECKOUT_ADDR: "checkout:8080" }),
      service("checkout", { KAFKA_ADDR: "kafka:9092" }),
      service("kafka", {}, "apache/kafka:4"),
    );

    expect(edgeBetween(design, "checkout", "kafka")).toMatchObject({
      mode: "async",
      provenance: { from: { source: "assumed" }, to: { source: "assumed" } },
    });
    expect(edgeBetween(design, "kafka", "checkout")).toBeUndefined();
  });

  it("makes a workload that no workload calls consume from the broker that it names", () => {
    const design = imported(
      service("accounting", { KAFKA_ADDR: "kafka:9092" }),
      service("kafka", {}, "apache/kafka:4"),
    );

    expect(edgeBetween(design, "kafka", "accounting")).toMatchObject({
      mode: "async",
      provenance: { from: { source: "assumed" }, to: { source: "assumed" } },
    });
    expect(edgeBetween(design, "accounting", "kafka")).toBeUndefined();
  });

  it("makes a workload behind an Ingress publish, because the client calls it", () => {
    const design = imported(
      service("orders", { RABBIT_URL: "amqp://rabbit:5672" }),
      service("rabbit", {}, "rabbitmq:3"),
      ingressTo("orders"),
    );

    expect(edgeBetween(design, "orders", "rabbit")?.mode).toBe("async");
    expect(edgeBetween(design, "rabbit", "orders")).toBeUndefined();
  });

  it("writes an assumed source in the one version of the format", () => {
    const { design } = importManifests(createIdFactory(), service("checkout"));
    const text = toDesignText(
      toDesignDocument(design, buildDefaultWorkload(design.nodes[0]?.id ?? "")),
    );

    expect(text).toMatch(/^schema: kzkt\/design@1$/m);
    expect(text).toContain("source: assumed");
  });
});

describe("importManifests on the manifests of the OpenTelemetry demo", () => {
  const design = importManifests(
    createIdFactory(),
    readFileSync("tests/journeys/fixtures/otel-demo-manifests.yaml", "utf8"),
  ).design;

  it("makes Valkey a Cache (A53, O1.1)", () => {
    expect(nodeByLabel(design, "valkey-cart")?.componentId).toBe("cache");
  });

  it("gives Kafka one publisher and two consumers, each asynchronous (A52)", () => {
    expect(edgeBetween(design, "checkout", "kafka")?.mode).toBe("async");
    expect(edgeBetween(design, "kafka", "accounting")?.mode).toBe("async");
    expect(edgeBetween(design, "kafka", "fraud-detection")?.mode).toBe("async");

    const kafka = nodeByLabel(design, "kafka");
    const kafkaEdges = design.edges.filter(
      (edge) => edge.from.nodeId === kafka?.id || edge.to.nodeId === kafka?.id,
    );
    expect(kafkaEdges).toHaveLength(3);
  });

  it("passes integrity, and solves", () => {
    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
    const solution = solve(
      { design, workload, registryVersion: "test", trafficFactor: 1 },
      { components: COMPONENTS },
    );
    expect(Object.keys(solution.nodes)).toHaveLength(design.nodes.length);
  });
});

describe("importManifests gives the client one front door (A50)", () => {
  const clientEdges = (design: Design) => {
    const clientId = design.nodes.find((node) => node.componentId === "client")?.id;
    return design.edges.filter((edge) => edge.from.nodeId === clientId);
  };
  const labelOf = (design: Design, nodeId: string) =>
    design.nodes.find((node) => node.id === nodeId)?.label;

  const exposed = (name: string, type: string) =>
    service(name).replace("spec:\n  selector:", `spec:\n  type: ${type}\n  selector:`);

  /** The labels of the nodes that a node with this label calls. */
  const listCalled = (design: Design, label: string) => {
    const caller = design.nodes.find((node) => node.label === label);
    return design.edges
      .filter((edge) => edge.from.nodeId === caller?.id)
      .map((edge) => labelOf(design, edge.to.nodeId));
  };

  it("enters at a load balancer for an Ingress, with no mark on either call", () => {
    const design = imported(
      service("worker"),
      service("api", { WORKER_ADDR: "worker:8080" }),
      service("admin"),
      ingressTo("admin"),
    );
    const [entry, ...others] = clientEdges(design);

    expect(others).toEqual([]);
    expect(labelOf(design, entry?.to.nodeId ?? "")).toBe("public");
    expect(entry).not.toHaveProperty("provenance");
    expect(listCalled(design, "public")).toEqual(["admin"]);
  });

  it("gives the load balancer no settings, and marks what the import chose", () => {
    const design = imported(service("api"), ingressTo("api"));

    const balancer = design.nodes.find((node) => node.label === "public");
    expect(balancer).toEqual({
      id: balancer?.id,
      componentId: "load-balancer",
      replicas: 1,
      label: "public",
      provenance: { componentId: { source: "assumed" }, replicas: { source: "assumed" } },
    });
  });

  it("splits the requests of one Ingress between its workloads, and marks the shares", () => {
    const twoPaths = `${ingressTo("api")}          - backend:
              service:
                name: admin
`;
    const design = imported(service("api"), service("admin"), twoPaths);

    const balancer = design.nodes.find((node) => node.label === "public");
    const behind = design.edges.filter((edge) => edge.from.nodeId === balancer?.id);
    expect(behind.map((edge) => edge.trafficShare)).toEqual([0.5, 0.5]);
    expect(behind[0]?.provenance).toEqual({ trafficShare: { source: "assumed" } });
  });

  it("makes one load balancer for each Ingress, and splits the client between them", () => {
    const design = imported(
      service("api"),
      service("admin"),
      ingressTo("api"),
      ingressTo("admin").replace("name: public", "name: internal"),
    );

    expect(clientEdges(design).map((edge) => labelOf(design, edge.to.nodeId))).toEqual([
      "public",
      "internal",
    ]);
    expect(clientEdges(design).map((edge) => edge.trafficShare)).toEqual([0.5, 0.5]);
    expect(listCalled(design, "internal")).toEqual(["admin"]);
  });

  describe("an Ingress", () => {
    const listSkipped = (...documents: string[]) =>
      importManifests(createIdFactory(), documents.join("\n---\n")).skipped.map(
        ({ label }) => label,
      );

    it("is the call of the client, and is not skipped, where it names a placed workload", () => {
      expect(listSkipped(service("api"), ingressTo("api"))).toEqual([]);
    });

    it("is listed as skipped where it names no workload that is on the board", () => {
      expect(listSkipped(service("api"), ingressTo("gone"))).toEqual(["Ingress/public"]);
    });
  });

  describe("with an Ingress that has a default backend", () => {
    const withDefault = (ingress: string, name: string) =>
      ingress.replace("spec:\n", `spec:\n  defaultBackend:\n    service:\n      name: ${name}\n`);
    const documents = [service("worker"), service("api", { WORKER_ADDR: "worker:8080" })];
    const listDoors = (ingress: string) =>
      listCalled(imported(...documents, service("admin"), ingress), "public");

    it("enters there where no rule names a Service", () => {
      const [head = ""] = ingressTo("unused").split("  rules:");
      expect(listDoors(withDefault(head, "admin"))).toEqual(["admin"]);
    });

    it("enters at the Service of a rule, where one names it", () => {
      expect(listDoors(withDefault(ingressTo("worker"), "admin"))).toEqual(["worker"]);
    });
  });

  it.each(["LoadBalancer", "NodePort"])(
    "enters at the workload behind a Service of type %s, with no mark",
    (type) => {
      const design = imported(service("api", { ADMIN_ADDR: "worker:8080" }), exposed("edge", type));
      const [entry, ...others] = clientEdges(design);

      expect(others).toEqual([]);
      expect(labelOf(design, entry?.to.nodeId ?? "")).toBe("edge");
      expect(entry).not.toHaveProperty("provenance");
    },
  );

  it("prefers an Ingress to a Service of type LoadBalancer", () => {
    const design = imported(service("api"), exposed("edge", "LoadBalancer"), ingressTo("api"));

    expect(listCalled(design, "public")).toEqual(["api"]);
    expect(clientEdges(design)).toHaveLength(1);
  });

  it("takes the workload with no caller that reaches the most workloads, and marks the choice", () => {
    const design = imported(
      service("nightly-worker"),
      service("proxy", { FRONTEND_ADDR: "frontend:8080" }),
      service("frontend", { CART_ADDR: "cart:8080" }),
      service("cart"),
    );
    const [entry, ...others] = clientEdges(design);

    expect(others).toEqual([]);
    expect(labelOf(design, entry?.to.nodeId ?? "")).toBe("proxy");
    expect(entry?.provenance).toEqual({ to: { source: "assumed" } });
  });

  it("takes the first workload in the order of the manifests when two reach as many", () => {
    const design = imported(service("first"), service("second"));

    expect(clientEdges(design).map((edge) => labelOf(design, edge.to.nodeId))).toEqual(["first"]);
  });

  it("still gives the client one edge when each workload has a caller", () => {
    const design = imported(
      service("ping", { PONG_ADDR: "pong:8080" }),
      service("pong", { PING_ADDR: "ping:8080" }),
    );

    expect(clientEdges(design)).toHaveLength(1);
  });

  it("does not enter at a consumer of a broker, which has a caller now (A52)", () => {
    const design = imported(
      service("accounting", { KAFKA_ADDR: "kafka:9092" }),
      service("frontend", { CHECKOUT_ADDR: "checkout:8080" }),
      service("checkout", { KAFKA_ADDR: "kafka:9092" }),
      service("kafka", {}, "apache/kafka:4"),
    );

    expect(clientEdges(design).map((edge) => labelOf(design, edge.to.nodeId))).toEqual([
      "frontend",
    ]);
  });
});

describe("importManifests assumes a rate that the design holds (A50)", () => {
  const read = (...documents: string[]) =>
    importManifests(createIdFactory(), documents.join("\n---\n"), COMPONENTS);

  const statusesAt = (result: ReturnType<typeof read>) => {
    if (!result.workload) throw new Error("the import should give a workload");

    return Object.values(
      solve(
        {
          design: result.design,
          workload: result.workload,
          registryVersion: "test",
          trafficFactor: 1,
        },
        { components: COMPONENTS },
      ).nodes,
    ).map((node) => node.status);
  };

  it("gives a workload that enters at the client, at a rate with the mark", () => {
    const result = read(service("api"));
    const clientId = result.design.nodes.find((node) => node.componentId === "client")?.id;

    expect(result.workload?.requestClasses.map((segment) => segment.entryNodeId)).toEqual([
      clientId,
    ]);
    expect(result.workload?.provenance).toEqual({ rps: { source: "assumed" } });
  });

  it("holds at that rate: each node keeps up at 1×", () => {
    const statuses = statusesAt(
      read(service("api", { DB_HOST: "db" }), service("db", {}, "postgres:16")),
    );

    expect(statuses.every((status) => status === "healthy" || status === "idle")).toBe(true);
  });

  it("gives no workload to a caller that has no registry", () => {
    expect(importManifests(createIdFactory(), service("api"))).not.toHaveProperty("workload");
  });

  it("is the same for the same input", () => {
    expect(read(service("api")).workload).toEqual(read(service("api")).workload);
  });
});

describe("importManifests on the manifests of the OpenTelemetry demo, at its front door (A50)", () => {
  const result = importManifests(
    createIdFactory(),
    readFileSync("tests/journeys/fixtures/otel-demo-manifests.yaml", "utf8"),
    COMPONENTS,
  );
  const { design } = result;

  it("gives the client one edge, and it goes to frontend-proxy", () => {
    const clientId = design.nodes.find((node) => node.componentId === "client")?.id;
    const entries = design.edges.filter((edge) => edge.from.nodeId === clientId);

    expect(entries.map((edge) => edge.to.nodeId)).toEqual([
      nodeByLabel(design, "frontend-proxy")?.id,
    ]);
  });

  it("holds at 1×, at a rate below the default of 2,000 rps", () => {
    if (!result.workload) throw new Error("the import should give a workload");

    const solution = solve(
      { design, workload: result.workload, registryVersion: "test", trafficFactor: 1 },
      { components: COMPONENTS },
    );
    const statuses = Object.values(solution.nodes).map((node) => node.status);
    // What fails with almost no traffic: the failure rate that each component declares.
    const atOneRps = solve(
      {
        design,
        workload: { ...result.workload, rps: 1 },
        registryVersion: "test",
        trafficFactor: 1,
      },
      { components: COMPONENTS },
    );

    expect(statuses.every((status) => status === "healthy" || status === "idle")).toBe(true);
    expect(solution.system.errorRate).toBeCloseTo(atOneRps.system.errorRate, 6);
    expect(result.workload.rps).toBeLessThan(2000);
    expect(result.workload.rps).toBeGreaterThan(0);
  });
});

describe("importManifests lists each object that it did not place (A51)", () => {
  const CONFIG_MAP = "kind: ConfigMap\nmetadata:\n  name: grafana-alerting\n";
  const SERVICE_ACCOUNT = "kind: ServiceAccount\nmetadata:\n  name: example\n";
  const DAEMON_SET =
    "kind: DaemonSet\nmetadata:\n  name: otel-collector\nspec:\n  template:\n    spec:\n      containers: []\n";

  const skippedOf = (...documents: string[]) =>
    importManifests(createIdFactory(), documents.join("\n---\n")).skipped;

  it("names an object of a kind that it does not read, as kind and name", () => {
    const skipped = skippedOf(service("api"), CONFIG_MAP, SERVICE_ACCOUNT);

    expect(skipped.map((each) => each.label)).toEqual([
      "ConfigMap/grafana-alerting",
      "ServiceAccount/example",
    ]);
    expect(new Set(skipped.map((each) => each.reason)).size).toBe(1);
  });

  it("gives a DaemonSet its own reason", () => {
    const [configMap, daemonSet] = skippedOf(service("api"), CONFIG_MAP, DAEMON_SET);

    expect(daemonSet?.label).toBe("DaemonSet/otel-collector");
    expect(daemonSet?.reason).toMatch(/each node/);
    expect(daemonSet?.reason).not.toBe(configMap?.reason);
  });

  it("gives a workload with fields absent a reason that differs from an unknown image", () => {
    const [halfWritten, unmapped] = skippedOf(
      "kind: Deployment\nmetadata:\n  name: half-written\nspec: {}\n",
      ORDERS_DB.replace("image: postgres:16", "image: example/custom-thing:1.0"),
    );

    expect(halfWritten?.label).toBe("Deployment/half-written");
    expect(unmapped?.label).toBe("StatefulSet/orders-db");
    expect(halfWritten?.reason).not.toBe(unmapped?.reason);
  });

  it("does not list a Service or an Ingress, which it reads for the edges", () => {
    expect(skippedOf(service("api"), ingressTo("api"))).toEqual([]);
  });

  it("names the two objects of the fixture that it did not place (O1.4)", () => {
    const { skipped } = importManifests(
      createIdFactory(),
      readFileSync("tests/journeys/fixtures/otel-demo-manifests.yaml", "utf8"),
    );

    expect(skipped.map((each) => each.label).sort()).toEqual([
      "ConfigMap/grafana-alerting",
      "ServiceAccount/example",
    ]);
  });
});
