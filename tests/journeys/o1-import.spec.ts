import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parseAllDocuments } from "yaml";

import { emptyWorkspace, openSharedPage, suiteState, waitForBoard } from "./workspace";

import type { Page } from "@playwright/test";

/**
 * O1 of `docs/reference/JOURNEYS.md`: the running system on the board, from its manifests and its
 * traces.
 *
 * The fixtures come from the OpenTelemetry demo 3.0.0 (Apache-2.0), which step 4 of the product
 * audit ran: nine workloads of its rendered Helm chart with the smallest ConfigMap and
 * ServiceAccount, and the first 50 lines of a trace export from the running demo, gzipped. Each
 * suite uploads its file once in `beforeAll`, the way a user gives a file, and empties the
 * workspace in `afterAll`. O1.3 and O1.5 have no test: no importer reads infrastructure code, and
 * nothing puts two imports into one design.
 */

const MANIFESTS = "tests/journeys/fixtures/otel-demo-manifests.yaml";
const TRACES = "tests/journeys/fixtures/otel-demo-traces.jsonl.gz";

interface ImportedNode {
  label: string;
  component: string;
  replicas: number;
  measured: string[];
}

interface ImportedEdge {
  from: string;
  to: string;
  mode: string;
}

interface ImportedDesign {
  nodes: ImportedNode[];
  edges: ImportedEdge[];
}

interface Manifest {
  kind: string;
  metadata: { name: string };
  spec?: { replicas?: number };
}

/**
 * Uploads a file to the import form, and returns the text of the preview before it is saved: the
 * preview is the only place that could say what the import skipped.
 */
const uploadToImport = async (
  page: Page,
  sourceName: string,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<string> => {
  await page.goto("/designs/import");
  await page.getByRole("radio", { name: sourceName }).click();
  await page.getByLabel("Or upload a file").setInputFiles(file);
  const preview = page.getByText(/^\d+ nodes?, \d+ edges?\.$/).locator("..");
  await expect(preview).toBeVisible();
  return preview.innerText();
};

/** Saves the previewed import, opens its board, and reads the design that the board holds. */
const saveAndRead = async (page: Page): Promise<ImportedDesign> => {
  await page.getByRole("button", { name: "Save and open" }).click();
  await page.waitForURL(/\/designs\/local\//);
  await waitForBoard(page);
  return page.evaluate(() => {
    const design = window.designStore?.getState().design;
    if (!design) return { nodes: [], edges: [] };
    const labelOf = (nodeId: string): string => {
      const node = design.nodes.find((candidate) => candidate.id === nodeId);
      return node?.label ?? node?.component ?? nodeId;
    };
    return {
      nodes: design.nodes.map((node) => ({
        label: node.label ?? node.component,
        component: node.component,
        replicas: node.replicas,
        measured: Object.keys(node.provenance ?? {}),
      })),
      edges: design.edges.map((edge) => ({
        from: labelOf(edge.from.node),
        to: labelOf(edge.to.node),
        mode: edge.mode,
      })),
    };
  });
};

const nodeNamed = (design: ImportedDesign, label: string): ImportedNode | undefined =>
  design.nodes.find((node) => node.label === label);

test.describe("O1.1 and O1.4: Kubernetes manifests", () => {
  test.describe.configure({ mode: "default" });

  const manifests = parseAllDocuments(readFileSync(MANIFESTS, "utf8")).map(
    (document) => document.toJS() as Manifest,
  );
  const workloads = manifests.filter(({ kind }) => ["Deployment", "StatefulSet"].includes(kind));
  const unmapped = manifests.filter(
    ({ kind }) => !["Deployment", "StatefulSet", "Service"].includes(kind),
  );
  const suite = suiteState<{ page: Page; preview: string; design: ImportedDesign }>();

  test.beforeAll(async ({ browser }, testInfo) => {
    const page = await openSharedPage(browser, testInfo);
    const preview = await uploadToImport(page, "Kubernetes", {
      name: "otel-demo-manifests.yaml",
      mimeType: "application/yaml",
      buffer: readFileSync(MANIFESTS),
    });
    const design = await saveAndRead(page);
    suite.set({ page, preview, design });
  });

  test.afterAll(async () => {
    const { page } = suite.get();
    await emptyWorkspace(page);
    await page.context().close();
  });

  test("O1.1: each workload becomes a node, with the replicas of its manifest", () => {
    const { design } = suite.get();
    const importedReplicas = Object.fromEntries(
      workloads.map(({ metadata }) => [metadata.name, nodeNamed(design, metadata.name)?.replicas]),
    );
    const declaredReplicas = Object.fromEntries(
      workloads.map(({ metadata, spec }) => [metadata.name, spec?.replicas ?? 1]),
    );

    expect(importedReplicas).toEqual(declaredReplicas);
  });

  test("O1.1: a Redis store becomes a cache, not a service", () => {
    test.fail(true, "A53: the manifest import makes Valkey an App Server");

    expect(nodeNamed(suite.get().design, "valkey-cart")?.component).toBe("cache.redis");
  });

  test("O1.4: the import lists each object that it skipped", () => {
    test.fail(true, "A51: the manifest import drops objects and lists none of them");
    const { preview } = suite.get();

    unmapped.forEach(({ metadata }) => {
      expect(preview).toContain(metadata.name);
    });
  });
});

test.describe("O1.2: an OpenTelemetry trace export", () => {
  test.describe.configure({ mode: "default" });

  const suite = suiteState<{ page: Page; design: ImportedDesign }>();

  test.beforeAll(async ({ browser }, testInfo) => {
    const page = await openSharedPage(browser, testInfo);
    await uploadToImport(page, "OpenTelemetry trace", {
      name: "otel-demo-traces.json",
      mimeType: "application/json",
      buffer: gunzipSync(readFileSync(TRACES)),
    });
    const design = await saveAndRead(page);
    suite.set({ page, design });
  });

  test.afterAll(async () => {
    const { page } = suite.get();
    await emptyWorkspace(page);
    await page.context().close();
  });

  test("O1.2: each call between two services becomes an edge, in the direction of the call", () => {
    const { edges } = suite.get().design;

    expect(edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: "frontend-proxy", to: "frontend" }),
        expect.objectContaining({ from: "frontend", to: "cart" }),
        expect.objectContaining({ from: "cart", to: "valkey-cart" }),
      ]),
    );
  });

  test("O1.2: a measured service time says that it was measured", () => {
    const { design } = suite.get();

    ["cart", "frontend", "frontend-proxy"].forEach((label) => {
      expect(nodeNamed(design, label)?.measured).toContain("serviceTimeP50Ms");
    });
  });

  test("O1.2: a message through a broker is not a synchronous request", () => {
    test.fail(
      true,
      "A57: the trace import makes each edge synchronous, and points consumers at their topic",
    );
    const brokerEdge = suite
      .get()
      .design.edges.find(
        ({ from, to }) => [from, to].includes("accounting") && [from, to].includes("orders"),
      );

    expect(brokerEdge).toBeDefined();
    expect(brokerEdge?.mode).not.toBe("sync");
  });
});
