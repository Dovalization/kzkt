import { parseAllDocuments } from "yaml";
import { z } from "zod";

/**
 * The Kubernetes resource subset this importer reads, and nothing past it — not
 * an API client. Four kinds, and only the fields the pipeline consumes; Zod
 * strips unknown keys, so a real manifest carrying a hundred others parses and
 * contributes nothing beyond what is declared here.
 *
 * **This is the one module that ships the `yaml` parser to the browser.**
 * Elsewhere that use is build-time only, to keep ~40KB out of the bundle
 * (`registry/yaml.ts`), but an uploaded manifest has no build step ahead of it.
 * `import-form.tsx` reaches this through a dynamic `import()`, so the cost
 * falls on someone who opens the import flow rather than on every page load.
 */

const K8sLabels = z.record(z.string(), z.string()).optional();

const K8sMetadata = z.object({
  name: z.string(),
  labels: K8sLabels,
});

const K8sEnvVar = z.object({
  name: z.string(),
  /** `valueFrom` (secretKeyRef, configMapKeyRef) exists in real manifests and
   *  is read by nothing here — a literal value is the only shape an edge can
   *  be inferred from. */
  value: z.string().optional(),
});

const K8sContainer = z.object({
  name: z.string(),
  image: z.string().optional(),
  env: z.array(K8sEnvVar).optional(),
});

const K8sWorkloadSpec = z.object({
  /** Absent means 1, Kubernetes' own default — resolved where a `NodeInstance`
   *  is built from this, not here. This schema states what the manifest says. */
  replicas: z.number().optional(),
  selector: z.object({ matchLabels: K8sLabels }).optional(),
  template: z.object({
    metadata: z.object({ labels: K8sLabels }).optional(),
    spec: z.object({ containers: z.array(K8sContainer) }),
  }),
});

const K8sDeployment = z.object({
  kind: z.literal("Deployment"),
  metadata: K8sMetadata,
  spec: K8sWorkloadSpec,
});

const K8sStatefulSet = z.object({
  kind: z.literal("StatefulSet"),
  metadata: K8sMetadata,
  spec: K8sWorkloadSpec,
});

const K8sService = z.object({
  kind: z.literal("Service"),
  metadata: K8sMetadata,
  spec: z.object({
    /** What a `Deployment`/`StatefulSet`'s pod labels are matched against to
     *  resolve which workload this Service fronts. */
    selector: K8sLabels,
    /** `LoadBalancer` and `NodePort` take traffic from outside the cluster. */
    type: z.string().optional(),
  }),
});

const K8sIngress = z.object({
  kind: z.literal("Ingress"),
  metadata: K8sMetadata,
  spec: z.object({
    rules: z
      .array(
        z.object({
          host: z.string().optional(),
          http: z
            .object({
              paths: z.array(
                z.object({
                  backend: z
                    .object({
                      service: z.object({ name: z.string() }).optional(),
                    })
                    .optional(),
                }),
              ),
            })
            .optional(),
        }),
      )
      .optional(),
  }),
});

/**
 * Discriminated on `kind`, the same field every real manifest already
 * discriminates on. A `Deployment` and a `StatefulSet` differ upstream (a
 * `StatefulSet` also names a headless `serviceName` and per-replica storage,
 * neither read here) but this pipeline treats them identically — both place a
 * workload with a replica count and a set of containers.
 */
export const K8sResource = z.discriminatedUnion("kind", [
  K8sDeployment,
  K8sStatefulSet,
  K8sService,
  K8sIngress,
]);
export type K8sResource = z.infer<typeof K8sResource>;

export type K8sWorkloadResource = z.infer<typeof K8sDeployment> | z.infer<typeof K8sStatefulSet>;
export type K8sServiceResource = z.infer<typeof K8sService>;
export type K8sIngressResource = z.infer<typeof K8sIngress>;

export const isK8sWorkload = (resource: K8sResource): resource is K8sWorkloadResource =>
  resource.kind === "Deployment" || resource.kind === "StatefulSet";

/**
 * Every recognized resource in a manifest set, in document order.
 *
 * `---`-separated documents are the normal shape of a real manifest bundle —
 * one file concatenating a `Deployment`, its `Service`, and whatever else a
 * team keeps beside them. `parseAllDocuments` gives each its own error rather
 * than failing the whole text on one bad chunk, which is what makes the skip
 * below a per-document decision rather than an all-or-nothing one.
 *
 * A document that parses as YAML but isn't one of the four kinds above —
 * `ConfigMap`, `Secret`, `Namespace`, RBAC, a CRD — is silently absent from
 * the result. That is not a skip in the sense the rest of this pipeline
 * reports: nothing here ever claimed to place a `ConfigMap` on the board, the
 * same way a blank line between two YAML documents isn't a dropped resource
 * either. A `Deployment` or `StatefulSet` this pipeline recognizes but cannot
 * map onto a registry component is a different, reportable case — that
 * happens one step later, once there is a component table to fail against.
 *
 * Never throws. A manifest set is untrusted, user-supplied input arriving at
 * runtime with no build-time gate ahead of it, so the failure mode is "parse
 * what can be read," not "reject the whole upload over one malformed
 * document" — the opposite posture from `registry/yaml.ts`'s `RegistryError`,
 * which is right for authored content this project ships itself.
 */
export const parseManifests = (yamlText: string): K8sResource[] =>
  readManifests(yamlText).resources;

/** An object of Kubernetes that the import did not read into a resource. */
export interface UnreadObject {
  kind: string;
  /** Empty when the object states none. */
  name: string;
  /** A kind of the four above, with the fields that the import reads absent. */
  isOfReadKind: boolean;
}

const READ_KINDS: readonly string[] = ["Deployment", "StatefulSet", "Service", "Ingress"];

const K8sObjectHeader = z.object({
  kind: z.string(),
  metadata: z.object({ name: z.string().optional() }).optional(),
});

export interface ManifestReading {
  resources: K8sResource[];
  unread: UnreadObject[];
}

/**
 * `parseManifests`, and each object that it left out.
 *
 * The parse dropped an object of a different kind before any list could name
 * it, so the preview showed nine nodes for eleven objects and said nothing
 * (A51). Only an object with a `kind` is named. A document that is not valid
 * YAML, or not an object of Kubernetes, stays absent, for the reason above.
 */
export const readManifests = (yamlText: string): ManifestReading => {
  const objects = parseAllDocuments(yamlText).flatMap((document): unknown[] => {
    if (document.errors.length > 0) return [];

    const value: unknown = document.toJS();
    return value === null || typeof value !== "object" ? [] : [value];
  });

  const resources: K8sResource[] = [];
  const unread: UnreadObject[] = [];

  objects.forEach((value) => {
    const resource = K8sResource.safeParse(value);
    if (resource.success) {
      resources.push(resource.data);
      return;
    }

    const header = K8sObjectHeader.safeParse(value);
    if (!header.success) return;

    unread.push({
      kind: header.data.kind,
      name: header.data.metadata?.name ?? "",
      isOfReadKind: READ_KINDS.includes(header.data.kind),
    });
  });

  return { resources, unread };
};
