import { inferEdges } from "kzkt/design/kubernetes-import/edges";
import { parseManifests } from "kzkt/design/kubernetes-import/manifest";
import { describe, expect, it } from "vitest";

/**
 * Edge inference, Phase 8 step 2. Every fixture is a full manifest bundle
 * parsed through `parseManifests`, not a hand-built `K8sResource` — the
 * property under test is what a real upload produces, not the shape of an
 * intermediate type.
 */

const CHECKOUT_API = `
kind: Deployment
metadata:
  name: checkout-api
  labels:
    app: checkout-api
spec:
  replicas: 3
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

describe("inferEdges", () => {
  it("connects a caller to the workload behind the Service it names in an env var", () => {
    const resources = parseManifests([CHECKOUT_API, ORDERS_DB, ORDERS_DB_SERVICE].join("\n---\n"));
    const edges = inferEdges(resources);

    expect(edges).toHaveLength(1);
    expect(edges[0]?.from.metadata.name).toBe("checkout-api");
    expect(edges[0]?.to.metadata.name).toBe("orders-db");
  });

  it("names no edge when the referenced Service matches no workload in this set", () => {
    // orders-db's own StatefulSet was left out of the upload — the Service
    // and the reference both exist, but there is nothing here to connect to.
    const resources = parseManifests([CHECKOUT_API, ORDERS_DB_SERVICE].join("\n---\n"));

    expect(inferEdges(resources)).toEqual([]);
  });

  it("names no edge when nothing references the Service at all", () => {
    const resources = parseManifests([ORDERS_DB, ORDERS_DB_SERVICE].join("\n---\n"));

    expect(inferEdges(resources)).toEqual([]);
  });

  it("matches a connection string that embeds the Service name, not only a bare hostname", () => {
    const withUrl = CHECKOUT_API.replace(
      "value: orders-db",
      "value: postgres://orders-db:5432/orders",
    );
    const resources = parseManifests([withUrl, ORDERS_DB, ORDERS_DB_SERVICE].join("\n---\n"));

    expect(inferEdges(resources)).toHaveLength(1);
  });

  it("deduplicates one caller referencing one Service across several env vars", () => {
    const withDuplicateRefs = CHECKOUT_API.replace(
      "env:\n            - name: ORDERS_DB_HOST\n              value: orders-db",
      "env:\n            - name: ORDERS_DB_HOST\n              value: orders-db\n            - name: ORDERS_DB_URL\n              value: postgres://orders-db:5432",
    );
    const resources = parseManifests(
      [withDuplicateRefs, ORDERS_DB, ORDERS_DB_SERVICE].join("\n---\n"),
    );

    expect(inferEdges(resources)).toHaveLength(1);
  });

  it("never draws a self-loop from a workload referencing its own Service", () => {
    const selfReferencing = ORDERS_DB.replace(
      "containers:\n        - name: orders-db\n          image: postgres:16",
      "containers:\n        - name: orders-db\n          image: postgres:16\n          env:\n            - name: SELF\n              value: orders-db",
    );
    const resources = parseManifests([selfReferencing, ORDERS_DB_SERVICE].join("\n---\n"));

    expect(inferEdges(resources)).toEqual([]);
  });

  it("draws one edge per workload a Service's selector matches, when it matches more than one", () => {
    const secondBackend = ORDERS_DB.replace("name: orders-db", "name: orders-db-replica-tracker");
    const resources = parseManifests(
      [CHECKOUT_API, ORDERS_DB, secondBackend, ORDERS_DB_SERVICE].join("\n---\n"),
    );

    const edges = inferEdges(resources);
    expect(edges.map((edge) => edge.to.metadata.name).sort()).toEqual([
      "orders-db",
      "orders-db-replica-tracker",
    ]);
  });
});
