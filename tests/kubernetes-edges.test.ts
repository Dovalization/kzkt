import { inferEdges } from "kzkt/design/kubernetes-import/edges";
import { readManifests } from "kzkt/design/kubernetes-import/manifest";
import { describe, expect, it } from "vitest";

/**
 * Edge inference, Phase 8 step 2. Every fixture is a full manifest bundle
 * parsed through `readManifests`, not a hand-built `K8sResource` — the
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
    const resources = readManifests(
      [CHECKOUT_API, ORDERS_DB, ORDERS_DB_SERVICE].join("\n---\n"),
    ).resources;
    const edges = inferEdges(resources);

    expect(edges).toHaveLength(1);
    expect(edges[0]?.from.metadata.name).toBe("checkout-api");
    expect(edges[0]?.to.metadata.name).toBe("orders-db");
  });

  it("names no edge when the referenced Service matches no workload in this set", () => {
    // orders-db's own StatefulSet was left out of the upload — the Service
    // and the reference both exist, but there is nothing here to connect to.
    const resources = readManifests([CHECKOUT_API, ORDERS_DB_SERVICE].join("\n---\n")).resources;

    expect(inferEdges(resources)).toEqual([]);
  });

  it("names no edge when nothing references the Service at all", () => {
    const resources = readManifests([ORDERS_DB, ORDERS_DB_SERVICE].join("\n---\n")).resources;

    expect(inferEdges(resources)).toEqual([]);
  });

  it("matches a connection string that embeds the Service name, not only a bare hostname", () => {
    const withUrl = CHECKOUT_API.replace(
      "value: orders-db",
      "value: postgres://orders-db:5432/orders",
    );
    const resources = readManifests(
      [withUrl, ORDERS_DB, ORDERS_DB_SERVICE].join("\n---\n"),
    ).resources;

    expect(inferEdges(resources)).toHaveLength(1);
  });

  it("deduplicates one caller referencing one Service across several env vars", () => {
    const withDuplicateRefs = CHECKOUT_API.replace(
      "env:\n            - name: ORDERS_DB_HOST\n              value: orders-db",
      "env:\n            - name: ORDERS_DB_HOST\n              value: orders-db\n            - name: ORDERS_DB_URL\n              value: postgres://orders-db:5432",
    );
    const resources = readManifests(
      [withDuplicateRefs, ORDERS_DB, ORDERS_DB_SERVICE].join("\n---\n"),
    ).resources;

    expect(inferEdges(resources)).toHaveLength(1);
  });

  it("never draws a self-loop from a workload referencing its own Service", () => {
    const selfReferencing = ORDERS_DB.replace(
      "containers:\n        - name: orders-db\n          image: postgres:16",
      "containers:\n        - name: orders-db\n          image: postgres:16\n          env:\n            - name: SELF\n              value: orders-db",
    );
    const resources = readManifests([selfReferencing, ORDERS_DB_SERVICE].join("\n---\n")).resources;

    expect(inferEdges(resources)).toEqual([]);
  });

  it("draws one edge per workload a Service's selector matches, when it matches more than one", () => {
    const secondBackend = ORDERS_DB.replace("name: orders-db", "name: orders-db-replica-tracker");
    const resources = readManifests(
      [CHECKOUT_API, ORDERS_DB, secondBackend, ORDERS_DB_SERVICE].join("\n---\n"),
    ).resources;

    const edges = inferEdges(resources);
    expect(edges.map((edge) => edge.to.metadata.name).sort()).toEqual([
      "orders-db",
      "orders-db-replica-tracker",
    ]);
  });

  /** A caller with one env value, and a Service named `ad` in front of a workload. */
  const resourcesNaming = (value: string) =>
    readManifests(
      [
        CHECKOUT_API.replace("value: orders-db", `value: ${JSON.stringify(value)}`),
        ORDERS_DB.replace("name: orders-db", "name: ad").replaceAll("app: orders-db", "app: ad"),
        ORDERS_DB_SERVICE.replace("name: orders-db", "name: ad").replace(
          "app: orders-db",
          "app: ad",
        ),
      ].join("\n---\n"),
    ).resources;

  it.each([
    ["a bare name", "ad"],
    ["a host and a port", "ad:8080"],
    ["the host of a URL", "http://ad:8080/v1"],
    ["the host of a URL with a path and no port", "http://ad/v1"],
    ["the host after the credentials of a URL", "amqp://user:secret@ad:5672"],
    ["a qualified name of the cluster", "ad.default.svc.cluster.local:8080"],
    ["an item of a list", "first:9092,ad:9092"],
    ["an item of a list with spaces", "first:9092, ad:9092"],
    ["the value of a key in a connection string", "Host=ad;Username=user"],
  ])("reads %s as the host that the Service names (A52)", (_label, value) => {
    expect(inferEdges(resourcesNaming(value))).toHaveLength(1);
  });

  it.each([
    ["letters inside a longer word", "http://load-balancer:8080"],
    ["the start of a longer name", "ad-server:8080"],
    ["the end of a longer name", "my-ad:8080"],
    ["the last label of a different host", "example.ad:8080"],
    ["a word in a sentence of settings", "service.criticality=advanced"],
    ["letters with no host position", "PLAINTEXT_HEADERS"],
    ["a path segment", "http://gateway:8080/ad"],
  ])("does not read %s as the Service (A52)", (_label, value) => {
    expect(inferEdges(resourcesNaming(value))).toEqual([]);
  });
});
