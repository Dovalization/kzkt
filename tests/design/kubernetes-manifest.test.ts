import { isK8sWorkload, readManifests } from "kzkt/design/kubernetes-import/manifest";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * Manifest reading, Phase 8 step 0. A manifest set is untrusted, user-supplied
 * text arriving at runtime with no build-time gate ahead of it — the property
 * under test throughout is that `readManifests` never throws and always
 * returns whatever it could recognize, rather than failing the whole upload
 * over one bad or irrelevant document.
 */

const DEPLOYMENT = `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-api
  labels:
    app: checkout-api
spec:
  replicas: 3
  selector:
    matchLabels:
      app: checkout-api
  template:
    metadata:
      labels:
        app: checkout-api
    spec:
      containers:
        - name: checkout-api
          image: example/checkout-api:1.2.3
          env:
            - name: ORDERS_DB_HOST
              value: orders-db
`;

const STATEFUL_SET = `
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: orders-db
spec:
  replicas: 3
  serviceName: orders-db
  selector:
    matchLabels:
      app: orders-db
  template:
    metadata:
      labels:
        app: orders-db
    spec:
      containers:
        - name: orders-db
          image: postgres:16
`;

const SERVICE = `
apiVersion: v1
kind: Service
metadata:
  name: orders-db
spec:
  selector:
    app: orders-db
  ports:
    - port: 5432
`;

const INGRESS = `
apiVersion: networking.k8s.io/v1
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
                name: checkout-api
`;

const CONFIG_MAP = `
apiVersion: v1
kind: ConfigMap
metadata:
  name: feature-flags
data:
  new-checkout: "true"
`;

describe("the resources readManifests reads", () => {
  it("parses a single Deployment", () => {
    const resources = readManifests(DEPLOYMENT).resources;

    expect(resources).toHaveLength(1);
    expect(resources[0]).toMatchObject({ kind: "Deployment", metadata: { name: "checkout-api" } });
  });

  it("parses a StatefulSet, a Service and an Ingress", () => {
    expect(readManifests(STATEFUL_SET).resources[0]).toMatchObject({ kind: "StatefulSet" });
    expect(readManifests(SERVICE).resources[0]).toMatchObject({ kind: "Service" });
    expect(readManifests(INGRESS).resources[0]).toMatchObject({ kind: "Ingress" });
  });

  it("reads every `---`-separated document in one text", () => {
    const bundle = [DEPLOYMENT, SERVICE, STATEFUL_SET].join("\n---\n");
    const resources = readManifests(bundle).resources;

    expect(resources.map((resource) => resource.kind)).toEqual([
      "Deployment",
      "Service",
      "StatefulSet",
    ]);
  });

  it("silently omits a kind this importer does not read", () => {
    // Not a reportable skip — nothing here ever claimed to place a ConfigMap.
    // Only a Deployment/StatefulSet unmappable to a component is reportable,
    // and that happens a step later, once there is a component table.
    const bundle = [CONFIG_MAP, DEPLOYMENT].join("\n---\n");

    expect(readManifests(bundle).resources).toHaveLength(1);
  });

  it("skips a malformed document but keeps reading the ones around it", () => {
    const malformed = "kind: [this is not valid YAML {{";
    const bundle = [DEPLOYMENT, malformed, SERVICE].join("\n---\n");

    const resources = readManifests(bundle).resources;
    expect(resources.map((resource) => resource.kind)).toEqual(["Deployment", "Service"]);
  });

  it("skips an empty document between separators", () => {
    const bundle = `${DEPLOYMENT}\n---\n\n---\n${SERVICE}`;

    expect(readManifests(bundle).resources.map((resource) => resource.kind)).toEqual([
      "Deployment",
      "Service",
    ]);
  });

  it("tolerates fields this schema does not name", () => {
    // StatefulSet's own `serviceName` above, and Deployment's `spec.strategy`
    // here — real manifests carry far more than four kinds ever read.
    const withExtraFields = DEPLOYMENT.replace(
      "spec:\n  replicas: 3",
      "spec:\n  replicas: 3\n  strategy:\n    type: RollingUpdate",
    );

    expect(readManifests(withExtraFields).resources).toHaveLength(1);
  });

  it("reads the objects of a `kind: List`, as `kubectl get -o yaml` writes them", () => {
    const list = JSON.stringify({
      apiVersion: "v1",
      kind: "List",
      metadata: { resourceVersion: "" },
      items: [
        parse(DEPLOYMENT),
        { apiVersion: "v1", kind: "List", items: [parse(SERVICE), null] },
        { apiVersion: "v1", kind: "Secret", metadata: { name: "orders-password" } },
      ],
    });

    const { resources, unread } = readManifests(list);

    expect(resources.map((resource) => resource.kind)).toEqual(["Deployment", "Service"]);
    expect(unread).toEqual([{ kind: "Secret", name: "orders-password", isOfReadKind: false }]);
  });

  it("never throws, even on text that is not YAML at all", () => {
    expect(() => readManifests("not yaml at all: {{{").resources).not.toThrow();
    expect(() => readManifests("").resources).not.toThrow();
    expect(readManifests("").resources).toEqual([]);
  });

  it("reads Kubernetes' own replica default as absent, not as 1", () => {
    // Resolving "absent means 1" is a later step's job — this schema states
    // only what the manifest actually says.
    const noReplicas = DEPLOYMENT.replace("  replicas: 3\n", "");

    const [deployment] = readManifests(noReplicas).resources;
    expect(
      deployment && isK8sWorkload(deployment) ? deployment.spec.replicas : undefined,
    ).toBeUndefined();
  });
});

describe("isK8sWorkload", () => {
  it("is true for a Deployment and a StatefulSet", () => {
    const [deployment] = readManifests(DEPLOYMENT).resources;
    const [statefulSet] = readManifests(STATEFUL_SET).resources;
    if (!deployment || !statefulSet) throw new Error("expected both fixtures to parse");

    expect(isK8sWorkload(deployment)).toBe(true);
    expect(isK8sWorkload(statefulSet)).toBe(true);
  });

  it("is false for a Service and an Ingress", () => {
    const [service] = readManifests(SERVICE).resources;
    const [ingress] = readManifests(INGRESS).resources;
    if (!service || !ingress) throw new Error("expected both fixtures to parse");

    expect(isK8sWorkload(service)).toBe(false);
    expect(isK8sWorkload(ingress)).toBe(false);
  });
});

describe("readManifests", () => {
  const CONFIG_MAP = "kind: ConfigMap\nmetadata:\n  name: grafana-alerting\ndata:\n  key: value\n";
  const DAEMON_SET =
    "kind: DaemonSet\nmetadata:\n  name: otel-collector\nspec:\n  template:\n    spec:\n      containers: []\n";

  it("names each object of a kind that the import does not read (A51)", () => {
    const { unread } = readManifests([DEPLOYMENT, CONFIG_MAP, DAEMON_SET].join("\n---\n"));

    expect(unread).toEqual([
      { kind: "ConfigMap", name: "grafana-alerting", isOfReadKind: false },
      { kind: "DaemonSet", name: "otel-collector", isOfReadKind: false },
    ]);
  });

  it("names an object of a kind that it reads, when the fields that it reads are absent", () => {
    const { resources, unread } = readManifests(
      "kind: Deployment\nmetadata:\n  name: half-written\nspec: {}\n",
    );

    expect(resources).toEqual([]);
    expect(unread).toEqual([{ kind: "Deployment", name: "half-written", isOfReadKind: true }]);
  });

  it.each([
    ["serving.knative.dev/v1", "Service", "Service.serving.knative.dev"],
    ["example.com/v1", "Deployment", "Deployment.example.com"],
  ])("names an object of %s, which only shares the kind %s", (apiVersion, kind, expected) => {
    const text = `apiVersion: ${apiVersion}\nkind: ${kind}\nmetadata:\n  name: search\nspec: {}\n`;

    expect(readManifests(text)).toEqual({
      resources: [],
      unread: [{ kind: expected, name: "search", isOfReadKind: false }],
    });
  });

  it.each(["apps/v1", "extensions/v1beta1"])("reads a Deployment of %s", (apiVersion) => {
    const text = DEPLOYMENT.replace("apiVersion: apps/v1", `apiVersion: ${apiVersion}`);
    expect(readManifests(text)).toMatchObject({ resources: [{ kind: "Deployment" }], unread: [] });
  });

  it("names an object that has no name", () => {
    expect(readManifests("kind: ConfigMap\ndata: {}\n").unread).toEqual([
      { kind: "ConfigMap", name: "", isOfReadKind: false },
    ]);
  });

  it("does not name a document that is not an object of Kubernetes", () => {
    const text = ["not a manifest at all: {{{", "just: some yaml", "- a\n- list", ""].join(
      "\n---\n",
    );

    expect(readManifests(text)).toEqual({ resources: [], unread: [] });
  });
});
