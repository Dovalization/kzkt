import { describe, expect, it } from "vitest";

import { componentIdFor } from "@/design/kubernetes-import/component-mapping";
import { isK8sWorkload, parseManifests } from "@/design/kubernetes-import/manifest";

import type { K8sWorkloadResource } from "@/design/kubernetes-import/manifest";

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

describe("componentIdFor", () => {
  it("maps a recognized datastore image regardless of kind", () => {
    expect(componentIdFor(workload("StatefulSet", "postgres:16"))).toBe("storage.nosql");
    expect(componentIdFor(workload("Deployment", "mongo:7"))).toBe("storage.nosql");
  });

  it("maps a recognized cache, queue and stream image", () => {
    expect(componentIdFor(workload("Deployment", "redis:7-alpine"))).toBe("cache.redis");
    expect(componentIdFor(workload("Deployment", "rabbitmq:3-management"))).toBe("queue.broker");
    expect(componentIdFor(workload("StatefulSet", "confluentinc/cp-kafka:7.5.0"))).toBe(
      "stream.log",
    );
  });

  it("matches an image hint case-insensitively and as a substring", () => {
    expect(componentIdFor(workload("Deployment", "MyRegistry/POSTGRES-custom:1.0"))).toBe(
      "storage.nosql",
    );
  });

  it("defaults an unrecognized Deployment image to compute.app_server", () => {
    // The common case: a team's own application image, matching nothing in
    // the infrastructure table.
    expect(componentIdFor(workload("Deployment", "example/checkout-api:1.2.3"))).toBe(
      "compute.app_server",
    );
  });

  it("leaves an unrecognized StatefulSet unmapped rather than guessing", () => {
    expect(
      componentIdFor(workload("StatefulSet", "example/custom-stateful-thing:1.0")),
    ).toBeUndefined();
  });

  it("leaves a workload with no image at all unmapped for a StatefulSet, defaulted for a Deployment", () => {
    expect(componentIdFor(workload("Deployment", undefined))).toBe("compute.app_server");
    expect(componentIdFor(workload("StatefulSet", undefined))).toBeUndefined();
  });
});
