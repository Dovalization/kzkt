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

const K8sBackend = z.object({
  service: z.object({ name: z.string() }).optional(),
});

const K8sIngress = z.object({
  kind: z.literal("Ingress"),
  metadata: K8sMetadata,
  spec: z.object({
    /** Where a request goes that no rule takes. */
    defaultBackend: K8sBackend.optional(),
    rules: z
      .array(
        z.object({
          host: z.string().optional(),
          http: z
            .object({
              paths: z.array(
                z.object({
                  backend: K8sBackend.optional(),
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

/** An object of Kubernetes that the import did not read into a resource. */
export interface UnreadObject {
  /** With the API group behind a dot, as `kubectl` writes it, where another group has the kind too. */
  kind: string;
  /** Empty when the object states none. */
  name: string;
  /** A kind of the four above, with the fields that the import reads absent. */
  isOfReadKind: boolean;
}

/** The API groups of each kind that the import reads. The core group has no name. */
const GROUPS_BY_READ_KIND: ReadonlyMap<string, readonly string[]> = new Map([
  ["Deployment", ["apps", "extensions"]],
  ["StatefulSet", ["apps"]],
  ["Service", [""]],
  ["Ingress", ["networking.k8s.io", "extensions"]],
]);

const K8sObjectHeader = z.object({
  apiVersion: z.string().optional().catch(undefined),
  kind: z.string(),
  metadata: z.object({ name: z.string().optional() }).optional(),
});

/** `kubectl get -o yaml` writes each object that it returns inside one of these. */
const K8sList = z.object({ kind: z.literal("List"), items: z.array(z.unknown()) });

const readListedObjects = (value: unknown): unknown[] => {
  const list = K8sList.safeParse(value);
  return list.success ? list.data.items.flatMap(readListedObjects) : [value];
};

/** `serving.knative.dev/v1` has a group, and `v1` has none. */
const getApiGroup = (apiVersion: string): string =>
  apiVersion.includes("/") ? (apiVersion.split("/")[0] ?? "") : "";

/** The group of an object that only shares its kind with one that the import reads. */
const findForeignGroup = (value: unknown): string | undefined => {
  const header = K8sObjectHeader.safeParse(value);
  if (!header.success || header.data.apiVersion === undefined) return undefined;

  const group = getApiGroup(header.data.apiVersion);
  const readGroups = GROUPS_BY_READ_KIND.get(header.data.kind);
  return readGroups === undefined || readGroups.includes(group) ? undefined : group;
};

export interface ManifestReading {
  resources: K8sResource[];
  unread: UnreadObject[];
}

/**
 * Every recognized resource in a manifest set, in document order, and each
 * object that it left out. Never throws.
 */
export const readManifests = (yamlText: string): ManifestReading => {
  const objects = parseAllDocuments(yamlText)
    .flatMap((document): unknown[] => {
      if (document.errors.length > 0) return [];

      return readListedObjects(document.toJS());
    })
    .filter((value) => value !== null && typeof value === "object");

  const resources: K8sResource[] = [];
  const unread: UnreadObject[] = [];

  objects.forEach((value) => {
    const foreignGroup = findForeignGroup(value);
    const resource = K8sResource.safeParse(value);
    if (resource.success && foreignGroup === undefined) {
      resources.push(resource.data);
      return;
    }

    const header = K8sObjectHeader.safeParse(value);
    if (!header.success) return;

    const { kind, metadata } = header.data;
    unread.push({
      kind: foreignGroup ? `${kind}.${foreignGroup}` : kind,
      name: metadata?.name ?? "",
      isOfReadKind: foreignGroup === undefined && GROUPS_BY_READ_KIND.has(kind),
    });
  });

  return { resources, unread };
};
