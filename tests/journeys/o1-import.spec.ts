import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseAllDocuments } from "yaml";

import { selectNode } from "./board";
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
 *
 * O2.2 has its test here and not in a file of its own, because it reads the observed figures
 * that the trace import wrote.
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
  /** The rate of the workload, and what the workload says that it rests on. */
  rate: { rps: number; source: string | undefined };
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
  await page.getByRole("tab", { name: sourceName }).click();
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
    const held = window.designStore?.getState();
    if (!held) return { nodes: [], edges: [], rate: { rps: 0, source: undefined } };
    const { design, workload } = held;
    const labelOf = (nodeId: string): string => {
      const node = design.nodes.find((candidate) => candidate.id === nodeId);
      return node?.label ?? node?.componentId ?? nodeId;
    };
    return {
      nodes: design.nodes.map((node) => ({
        label: node.label ?? node.componentId,
        component: node.componentId,
        replicas: node.replicas,
        measured: Object.keys(node.provenance ?? {}),
      })),
      edges: design.edges.map((edge) => ({
        from: labelOf(edge.from.nodeId),
        to: labelOf(edge.to.nodeId),
        mode: edge.mode,
      })),
      rate: { rps: workload.rps, source: workload.provenance?.rps?.source },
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
    expect(nodeNamed(suite.get().design, "valkey-cart")?.component).toBe("cache");
  });

  test("O1.1: the client has one front door, and the header marks the rate as assumed", async () => {
    const { page, design } = suite.get();
    const frontDoors = design.edges.filter(({ from }) => from === "client");

    expect(frontDoors.map(({ to }) => to)).toEqual(["frontend-proxy"]);
    expect(design.rate.source).toBe("assumed");
    await expect(page.getByRole("button", { name: /^Traffic, / })).toContainText("filled in");
  });

  test("O1.4: the import lists each object that it skipped", () => {
    const { preview } = suite.get();

    unmapped.forEach(({ metadata }) => {
      expect(preview).toContain(metadata.name);
    });
  });

  // The last test of the suite, because it changes the design that the others read.
  test("O1.6: a user changes the kind of a node, and the node keeps its name and its edges", async () => {
    const { page, design } = suite.get();
    const edgesOfCart = design.edges.filter(({ from, to }) => [from, to].includes("cart")).length;

    await selectNode(page, "cart");
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Change component…" }).click();
    await page.getByRole("option", { name: "Worker", exact: true }).click();

    const changed = await page.evaluate(() => {
      const held = window.designStore?.getState().design;
      const node = held?.nodes.find((candidate) => candidate.label === "cart");
      const edges = held?.edges.filter((edge) =>
        [edge.from.nodeId, edge.to.nodeId].includes(node?.id ?? ""),
      );
      return { component: node?.componentId, edges: edges?.length };
    });
    expect(changed).toEqual({ component: "worker", edges: edgesOfCart });
  });
});

test.describe("O1.2, O1.4 and O2.2: an OpenTelemetry trace export", () => {
  test.describe.configure({ mode: "default" });

  const suite = suiteState<{ page: Page; preview: string; design: ImportedDesign }>();

  test.beforeAll(async ({ browser }, testInfo) => {
    const page = await openSharedPage(browser, testInfo);
    const preview = await uploadToImport(page, "OpenTelemetry trace", {
      name: "otel-demo-traces.jsonl.gz",
      mimeType: "application/gzip",
      buffer: readFileSync(TRACES),
    });
    const design = await saveAndRead(page);
    suite.set({ page, preview, design });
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
    const brokerEdge = suite
      .get()
      .design.edges.find(
        ({ from, to }) => [from, to].includes("accounting") && [from, to].includes("orders"),
      );

    expect(brokerEdge).toEqual({ from: "orders", to: "accounting", mode: "async" });
  });

  test("O1.2: the rate of the workload comes from the spans, and says that it was measured", async () => {
    const { page, preview, design } = suite.get();

    expect(preview).toContain("The rate is 1.72 rps: 55 requests entered frontend-proxy in 32 s.");
    expect(design.rate).toEqual({ rps: 1.72, source: "measured" });
    await expect(page.getByRole("button", { name: /^Traffic, / })).toContainText("1.7 rps");
  });

  test("O1.4: the import says why a service has no measured service time", () => {
    const { preview } = suite.get();

    expect(preview).toContain("The import took no service time from these:");
    expect(preview).toContain("accounting");
  });

  test("O2.2: a node shows its observed figures beside the figures of the board", async () => {
    const { page } = suite.get();

    await selectNode(page, "frontend");
    const observed = page.getByRole("table", { name: "In production" });

    await expect(observed.getByRole("spinbutton", { name: "Dashboard rate" })).toHaveValue("1.5");
    await expect(observed.getByRole("row", { name: /^Rate/ })).toContainText("0%");
    await expect(observed.getByRole("row", { name: /^p50/ })).toContainText(/[+−]\d+%/);
  });

  test("O2.2: a p50 from 4 requests shows no difference, and says why (T3)", async () => {
    const { page } = suite.get();

    await selectNode(page, "cart");
    const observed = page.getByRole("table", { name: "In production" });

    await expect(observed.getByRole("row", { name: /^p50/ })).toContainText("too few");
    await expect(observed.getByRole("row", { name: /^p50/ })).not.toContainText("%");
    await expect(
      page.getByText(
        "The observed p50 comes from 4 requests. That is too few for an interval, so the board shows no difference.",
      ),
    ).toBeVisible();
  });

  test("O2.2: a p50 from 18 requests shows its interval, and no difference inside it (T3)", async () => {
    const { page } = suite.get();

    await selectNode(page, "product-catalog");
    const observed = page.getByRole("table", { name: "In production" });

    await expect(
      page.getByText(
        /^The observed p50 comes from 18 requests\. Its 90% interval is [\d.]+ to [\d.]+ ms\.$/,
      ),
    ).toBeVisible();
    await expect(observed.getByRole("row", { name: /^p50/ })).toContainText("inside");
    await expect(page.getByText(/inside that interval/)).toBeVisible();
  });
});
