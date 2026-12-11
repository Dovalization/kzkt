import { findWorkloadComponent } from "kzkt/design/kubernetes-import/component-mapping";
import { isK8sWorkload, parseManifests } from "kzkt/design/kubernetes-import/manifest";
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
  const [resource] = parseManifests(`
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
`);

  if (!resource || !isK8sWorkload(resource)) {
    throw new Error("expected the fixture to parse as a workload");
  }
  return resource;
};

const componentId = (subject: K8sWorkloadResource): string | undefined =>
  findWorkloadComponent(subject)?.componentId;

describe("workloadComponent", () => {
  it("maps a recognized datastore image regardless of kind", () => {
    expect(componentId(workload("StatefulSet", "postgres:16"))).toBe("storage.sql");
    expect(componentId(workload("Deployment", "mongo:7"))).toBe("storage.nosql");
  });

  it("maps a recognized cache, queue and stream image", () => {
    expect(componentId(workload("Deployment", "redis:7-alpine"))).toBe("cache.redis");
    expect(componentId(workload("Deployment", "rabbitmq:3-management"))).toBe("queue.broker");
    expect(componentId(workload("StatefulSet", "confluentinc/cp-kafka:7.5.0"))).toBe("stream.log");
  });

  it("maps a recognized search index image to storage.search, not storage.nosql", () => {
    expect(componentId(workload("StatefulSet", "elasticsearch:8.11.0"))).toBe("storage.search");
    expect(componentId(workload("StatefulSet", "opensearchproject/opensearch:2.11.0"))).toBe(
      "storage.search",
    );
  });

  it("maps a recognized vector store image to storage.vector", () => {
    expect(componentId(workload("StatefulSet", "semitechnologies/weaviate:1.23.0"))).toBe(
      "storage.vector",
    );
    expect(componentId(workload("StatefulSet", "milvusdb/milvus:v2.3.0"))).toBe("storage.vector");
    expect(componentId(workload("StatefulSet", "qdrant/qdrant:v1.7.0"))).toBe("storage.vector");
    expect(componentId(workload("StatefulSet", "chromadb/chroma:0.4.0"))).toBe("storage.vector");
  });

  it("matches an image hint case-insensitively and as a substring", () => {
    expect(componentId(workload("Deployment", "MyRegistry/POSTGRES-custom:1.0"))).toBe(
      "storage.sql",
    );
  });

  it("defaults an unrecognized Deployment image to compute.app_server", () => {
    // The common case: a team's own application image, matching nothing in
    // the infrastructure table.
    expect(componentId(workload("Deployment", "example/checkout-api:1.2.3"))).toBe(
      "compute.app_server",
    );
  });

  it("leaves an unrecognized StatefulSet unmapped rather than guessing", () => {
    expect(
      componentId(workload("StatefulSet", "example/custom-stateful-thing:1.0")),
    ).toBeUndefined();
  });

  it("leaves a workload with no image at all unmapped for a StatefulSet, defaulted for a Deployment", () => {
    expect(componentId(workload("Deployment", undefined))).toBe("compute.app_server");
    expect(componentId(workload("StatefulSet", undefined))).toBeUndefined();
  });

  it.each([
    "ghcr.io/valkey-io/valkey:9.0.4-alpine3.23",
    "eqalpha/keydb:6",
    "dragonflydb/dragonfly",
  ])("maps %s to the Cache, as a fork of Redis (A53)", (image) => {
    expect(componentId(workload("Deployment", image))).toBe("cache.redis");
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
      componentId: "compute.app_server",
      role: "service",
    });
  });
});
