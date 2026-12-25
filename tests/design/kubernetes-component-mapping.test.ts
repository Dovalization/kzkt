import { findWorkloadComponent } from "kzkt/design/kubernetes-import/component-mapping";
import { isK8sWorkload, readManifests } from "kzkt/design/kubernetes-import/manifest";
import { describe, expect, it } from "vitest";

import type { K8sWorkloadResource } from "kzkt/design/kubernetes-import/manifest";

/**
 * Resource → component mapping, Phase 8 step 1. Every case is read off a
 * parsed manifest rather than hand-built, so a schema drift in `manifest.ts`
 * fails here too, not only in its own suite.
 */

const workload = (
  kind: "Deployment" | "StatefulSet",
  image: string | undefined,
): K8sWorkloadResource => {
  const [resource] = readManifests(`
kind: ${kind}
metadata:
  name: subject
spec:
  replicas: 1
  template:
    spec:
      containers:
        - name: subject
          ${image ? `image: ${image}` : ""}
`).resources;

  if (!resource || !isK8sWorkload(resource)) {
    throw new Error("expected the fixture to parse as a workload");
  }
  return resource;
};

const componentId = (subject: K8sWorkloadResource): string | undefined =>
  findWorkloadComponent(subject)?.componentId;

describe("workloadComponent", () => {
  it("maps a recognized datastore image regardless of kind", () => {
    expect(componentId(workload("StatefulSet", "postgres:16"))).toBe("sql-store");
    expect(componentId(workload("Deployment", "mongo:7"))).toBe("nosql-store");
  });

  it("maps a recognized cache, queue and stream image", () => {
    expect(componentId(workload("Deployment", "redis:7-alpine"))).toBe("cache");
    expect(componentId(workload("Deployment", "rabbitmq:3-management"))).toBe("queue");
    expect(componentId(workload("StatefulSet", "confluentinc/cp-kafka:7.5.0"))).toBe(
      "event-stream",
    );
  });

  it("maps a recognized search index image to search-index, not nosql-store", () => {
    expect(componentId(workload("StatefulSet", "elasticsearch:8.11.0"))).toBe("search-index");
    expect(componentId(workload("StatefulSet", "opensearchproject/opensearch:2.11.0"))).toBe(
      "search-index",
    );
  });

  it("maps a recognized vector store image to vector-store", () => {
    expect(componentId(workload("StatefulSet", "semitechnologies/weaviate:1.23.0"))).toBe(
      "vector-store",
    );
    expect(componentId(workload("StatefulSet", "milvusdb/milvus:v2.3.0"))).toBe("vector-store");
    expect(componentId(workload("StatefulSet", "qdrant/qdrant:v1.7.0"))).toBe("vector-store");
    expect(componentId(workload("StatefulSet", "chromadb/chroma:0.4.0"))).toBe("vector-store");
  });

  it("matches an image hint case-insensitively and as a part of the name", () => {
    expect(componentId(workload("Deployment", "MyRegistry/POSTGRES-custom:1.0"))).toBe("sql-store");
  });

  it.each([
    ["postgres:16", "sql-store"],
    ["docker.io/bitnami/postgresql:16.2.0-debian-12", "sql-store"],
    ["bitnami/mongodb", "nosql-store"],
    ["cockroachdb/cockroach:v24.1.0", "nosql-store"],
    ["localhost:5000/redis:7", "cache"],
    ["redis@sha256:0123456789abcdef", "cache"],
    ["quay.io/strimzi/kafka:0.39.0-kafka-3.6.1", "event-stream"],
    ["nats:2.10-alpine", "queue"],
  ])("takes %s as the product itself, which is no guess", (image, expected) => {
    expect(findWorkloadComponent(workload("StatefulSet", image))).toMatchObject({
      componentId: expected,
      isAssumed: false,
    });
  });

  it.each([
    ["confluentinc/cp-kafka:7.5.0", "event-stream"],
    ["registry.example.com/shop/orders-kafka-consumer:1.4.2", "event-stream"],
    ["quay.io/prometheuscommunity/postgres-exporter:v0.15.0", "sql-store"],
    ["oliver006/redis_exporter", "cache"],
    ["opensearchproject/opensearch-dashboards:2.11.0", "search-index"],
    ["ghcr.io/open-telemetry/demo:3.0.0-kafka", "event-stream"],
  ])("marks %s as a guess, because the product is only a part of it", (image, expected) => {
    expect(findWorkloadComponent(workload("Deployment", image))).toMatchObject({
      componentId: expected,
      isAssumed: true,
    });
  });

  it.each([
    "redis.example.com/platform/admin-tools:3",
    "rabbitmqoperator/cluster-operator:2.9.0",
    "example/donatsu-shop:1.0",
    "example/checkout-api@sha256:0123456789abcdef",
  ])("reads no product in %s", (image) => {
    expect(componentId(workload("Deployment", image))).toBe("app-server");
    expect(componentId(workload("StatefulSet", image))).toBeUndefined();
  });

  it("takes the container that is a product before one that has a product in its name", () => {
    const [resource] = readManifests(`
kind: StatefulSet
metadata:
  name: subject
spec:
  template:
    spec:
      containers:
        - name: metrics
          image: example/postgres-exporter:1
        - name: subject
          image: redis:7
`).resources;
    if (!resource || !isK8sWorkload(resource)) throw new Error("expected a workload");

    expect(findWorkloadComponent(resource)).toMatchObject({
      componentId: "cache",
      isAssumed: false,
    });
  });

  it("defaults an unrecognized Deployment image to app-server", () => {
    // The common case: a team's own application image, matching nothing in
    // the infrastructure table.
    expect(componentId(workload("Deployment", "example/checkout-api:1.2.3"))).toBe("app-server");
  });

  it("leaves an unrecognized StatefulSet unmapped rather than guessing", () => {
    expect(
      componentId(workload("StatefulSet", "example/custom-stateful-thing:1.0")),
    ).toBeUndefined();
  });

  it("leaves a workload with no image at all unmapped for a StatefulSet, defaulted for a Deployment", () => {
    expect(componentId(workload("Deployment", undefined))).toBe("app-server");
    expect(componentId(workload("StatefulSet", undefined))).toBeUndefined();
  });

  it.each([
    "ghcr.io/valkey-io/valkey:9.0.4-alpine3.23",
    "eqalpha/keydb:6",
    "dragonflydb/dragonfly",
  ])("maps %s to the Cache, as a fork of Redis (A53)", (image) => {
    expect(componentId(workload("Deployment", image))).toBe("cache");
  });

  it("says which role the component has, because the edges of a broker and a store differ", () => {
    expect(findWorkloadComponent(workload("StatefulSet", "postgres:16"))?.role).toBe("store");
    expect(findWorkloadComponent(workload("Deployment", "redis:7"))?.role).toBe("store");
    expect(
      findWorkloadComponent(workload("StatefulSet", "confluentinc/cp-kafka:7.5.0"))?.role,
    ).toBe("broker");
    expect(findWorkloadComponent(workload("Deployment", "rabbitmq:3"))?.role).toBe("broker");
  });

  it("gives a Deployment with an unknown image the role of a service, which is a guess (A53)", () => {
    expect(findWorkloadComponent(workload("Deployment", "example/checkout-api:1.2.3"))).toEqual({
      componentId: "app-server",
      role: "service",
      isAssumed: true,
    });
  });
});
