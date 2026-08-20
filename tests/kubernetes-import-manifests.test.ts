import { canonicalDesignForm } from "kzkt/design/canonical-form";
import { assertDesignIntegrity } from "kzkt/design/integrity";
import { importManifests } from "kzkt/design/kubernetes-import/import-manifests";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";

/**
 * `importManifests`, Phase 8 step 3. The property that matters most
 * throughout is invariant 6: whatever this produces has to run, without
 * edits, the same way `createSeedDesign`'s output always has — so most cases
 * here solve the result rather than only inspecting its shape.
 */

const COMPONENTS = loadComponentRegistry();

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

    const workload = createDefaultWorkload(design.nodes[0]?.id ?? "");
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
    expect(app?.component).toBe("compute.app_server");
    expect(db?.component).toBe("storage.sql");

    const clientId = design.nodes.find((node) => node.component === "traffic.client")?.id;
    expect(design.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: { node: clientId }, to: { node: app?.id } }),
        expect.objectContaining({ from: { node: app?.id }, to: { node: db?.id } }),
      ]),
    );
    expect(design.edges).toHaveLength(2);
  });

  it("reads replicas from the manifest", () => {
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
    expect(nodeByLabel(design, "checkout-api")?.provenance).toEqual({
      replicas: { source: "derived" },
    });
  });

  it("skips and reports a workload it cannot map, without breaking the rest of the import", () => {
    const unmappable = ORDERS_DB.replace("image: postgres:16", "image: example/custom-thing:1.0");
    const { design, skipped } = importManifests(
      createIdFactory(),
      [CHECKOUT_API, unmappable, ORDERS_DB_SERVICE].join("\n---\n"),
    );

    expect(skipped).toEqual(["StatefulSet/orders-db"]);
    expect(nodeByLabel(design, "orders-db")).toBeUndefined();
    // The edge that would have named it is dropped too — it cannot point at
    // a node that was never created.
    expect(design.edges.some((edge) => edge.to.node === "orders-db")).toBe(false);

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();
  });

  it("connects the client to a workload an Ingress names, over the in-degree fallback", () => {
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

    const db = nodeByLabel(design, "orders-db");
    const clientId = design.nodes.find((node) => node.component === "traffic.client")?.id;
    expect(design.edges).toContainEqual(
      expect.objectContaining({ from: { node: clientId }, to: { node: db?.id } }),
    );
  });

  it("connects the client to every workload nothing else in the set calls, absent an Ingress", () => {
    const standaloneWorker = `
kind: Deployment
metadata:
  name: nightly-worker
  labels:
    app: nightly-worker
spec:
  replicas: 1
  template:
    metadata:
      labels:
        app: nightly-worker
    spec:
      containers:
        - name: nightly-worker
          image: example/nightly-worker:1.0
`;
    const { design } = importManifests(
      createIdFactory(),
      [CHECKOUT_API, ORDERS_DB, ORDERS_DB_SERVICE, standaloneWorker].join("\n---\n"),
    );

    const clientId = design.nodes.find((node) => node.component === "traffic.client")?.id;
    const checkoutApi = nodeByLabel(design, "checkout-api");
    const worker = nodeByLabel(design, "nightly-worker");

    // checkout-api and nightly-worker both have nothing calling them —
    // orders-db does (checkout-api calls it), so it gets no client edge.
    expect(design.edges).toContainEqual(
      expect.objectContaining({ from: { node: clientId }, to: { node: checkoutApi?.id } }),
    );
    expect(design.edges).toContainEqual(
      expect.objectContaining({ from: { node: clientId }, to: { node: worker?.id } }),
    );
    const db = nodeByLabel(design, "orders-db");
    expect(design.edges).not.toContainEqual(
      expect.objectContaining({ from: { node: clientId }, to: { node: db?.id } }),
    );
  });

  it("stays valid and simulable with no Service anywhere in the set — topology-only, invariant 6", () => {
    // Two recognized workloads and no Service, no Ingress, no env var
    // naming either — nothing here can be connected to anything else, only
    // to the synthesized client, which is exactly what invariant 6 requires
    // this pipeline to still produce a runnable design from.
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
    expect(design.edges).toHaveLength(2); // client -> each, nothing between them
    expect(
      design.edges.some(
        (edge) => edge.from.node !== design.nodes[0]?.id && edge.to.node !== design.nodes[0]?.id,
      ),
    ).toBe(false);

    expect(() => {
      assertDesignIntegrity(design, COMPONENTS);
    }).not.toThrow();

    const workload = createDefaultWorkload(design.nodes[0]?.id ?? "");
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
    expect(design.nodes[0]?.component).toBe("traffic.client");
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
    expect(canonicalDesignForm(first.design)).toBe(canonicalDesignForm(second.design));
  });
});
