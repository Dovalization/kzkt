import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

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
 * What an importer reads from a file has its tests in `tests/kubernetes-import-manifests.test.ts`,
 * `tests/otel-import-traces.test.ts` and `tests/components/import-form.test.tsx`: O1.1, O1.2 and O1.4.
 *
 * O2.2 has its test here and not in a file of its own, because it reads the observed figures
 * that the trace import wrote.
 */

const MANIFESTS = "tests/journeys/fixtures/otel-demo-manifests.yaml";
const TRACES = "tests/journeys/fixtures/otel-demo-traces.jsonl.gz";

interface ImportedEdge {
  from: string;
  to: string;
}

interface ImportedDesign {
  edges: ImportedEdge[];
  /** The rate of the workload, and what the workload says that it rests on. */
  rate: { rps: number; source: string | undefined };
}

/** Uploads a file to the import form, and waits for its preview. */
const uploadToImport = async (
  page: Page,
  sourceName: string,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<void> => {
  await page.goto("/designs/import");
  await page.getByRole("tab", { name: sourceName }).click();
  await page.getByLabel("Or upload a file").setInputFiles(file);
  await expect(page.getByText(/^\d+ nodes?, \d+ edges?\.$/)).toBeVisible();
};

/** Saves the previewed import, opens its board, and reads the design that the board holds. */
const saveAndRead = async (page: Page): Promise<ImportedDesign> => {
  await page.getByRole("button", { name: "Save and open" }).click();
  await page.waitForURL(/\/designs\/local\//);
  await waitForBoard(page);
  return page.evaluate(() => {
    const held = window.designStore?.getState();
    if (!held) return { edges: [], rate: { rps: 0, source: undefined } };
    const { design, workload } = held;
    const labelOf = (nodeId: string): string => {
      const node = design.nodes.find((candidate) => candidate.id === nodeId);
      return node?.label ?? node?.componentId ?? nodeId;
    };
    return {
      edges: design.edges.map((edge) => ({
        from: labelOf(edge.from.nodeId),
        to: labelOf(edge.to.nodeId),
      })),
      rate: { rps: workload.rps, source: workload.provenance?.rps?.source },
    };
  });
};

test.describe("O1.1 and O1.6: Kubernetes manifests", () => {
  test.describe.configure({ mode: "default" });

  const suite = suiteState<{ page: Page; design: ImportedDesign }>();

  test.beforeAll(async ({ browser }, testInfo) => {
    const page = await openSharedPage(browser, testInfo);
    await uploadToImport(page, "Kubernetes", {
      name: "otel-demo-manifests.yaml",
      mimeType: "application/yaml",
      buffer: readFileSync(MANIFESTS),
    });
    const design = await saveAndRead(page);
    suite.set({ page, design });
  });

  test.afterAll(async () => {
    const { page } = suite.get();
    await emptyWorkspace(page);
    await page.context().close();
  });

  test("O1.1: the client has one front door, and the header marks the rate as assumed", async () => {
    const { page, design } = suite.get();
    const frontDoors = design.edges.filter(({ from }) => from === "client");

    expect(frontDoors.map(({ to }) => to)).toEqual(["frontend-proxy"]);
    expect(design.rate.source).toBe("assumed");
    await expect(page.getByRole("button", { name: /^Traffic, / })).toContainText("filled in");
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

test.describe("O2.2: an OpenTelemetry trace export", () => {
  test.describe.configure({ mode: "default" });

  const suite = suiteState<{ page: Page; design: ImportedDesign }>();

  test.beforeAll(async ({ browser }, testInfo) => {
    const page = await openSharedPage(browser, testInfo);
    await uploadToImport(page, "OpenTelemetry trace", {
      name: "otel-demo-traces.jsonl.gz",
      mimeType: "application/gzip",
      buffer: readFileSync(TRACES),
    });
    const design = await saveAndRead(page);
    suite.set({ page, design });
  });

  test.afterAll(async () => {
    const { page } = suite.get();
    await emptyWorkspace(page);
    await page.context().close();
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
