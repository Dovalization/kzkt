import { test } from "@playwright/test";
import { cpus, totalmem } from "node:os";

import { emptyWorkspace, openSharedPage, suiteState } from "../journeys/workspace";
import {
  frameIntervals,
  heapAfterCollection,
  median,
  openTime,
  record,
  recordEnvironment,
  repeat,
  seedStressDesign,
} from "./measure";

import type { Page } from "@playwright/test";

/**
 * Open time, frame time and memory on the stress trees, at each size.
 *
 * Each size seeds its tree once in `beforeAll`, through the design-file import, and empties the
 * workspace in `afterAll`. Every measure runs five times; the report gives the median and the worst
 * of the five. The traffic animation runs whenever a design is open, so the frame sample with no
 * input is the animation's own frame time.
 */
const TREE_SIZES = [25, 100, 250, 500, 1000] as const;
const RUNS = 5;
const FRAME_SAMPLE_MS = 5_000;

test("the machine, the browser and the renderer", async ({ browser, page }) => {
  const renderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "no WebGL 2";
  });
  const machine = `${cpus()[0]?.model ?? "unknown CPU"}, ${(totalmem() / 1024 ** 3).toFixed(0)} GB`;

  recordEnvironment(`Chromium ${browser.version()} on ${machine}. WebGL: ${renderer}`);
});

for (const size of TREE_SIZES) {
  test.describe(`a tree of ${size.toString()} nodes`, () => {
    const design = `tree-${size.toString()}`;
    const suite = suiteState<{ page: Page; address: string }>();

    test.beforeAll(async ({ browser }, testInfo) => {
      const page = await openSharedPage(browser, testInfo);
      const address = await seedStressDesign(
        page,
        `docs/evidence/testbeds/product-audit/stress/${design}.design.yaml`,
      );
      suite.set({ page, address });
    });

    test.afterAll(async () => {
      const { page } = suite.get();
      await emptyWorkspace(page);
      await page.context().close();
    });

    test("open time", async () => {
      const { page, address } = suite.get();
      const values = await repeat(RUNS, () => openTime(page, address));
      await record({ measure: "Open time", design, unit: "ms", values });
    });

    test("frame time, traffic animation", async () => {
      const { page, address } = suite.get();
      await openTime(page, address);
      const samples = await repeat(RUNS, () => frameIntervals(page, FRAME_SAMPLE_MS));
      await record({
        measure: "Frame time, traffic animation (median frame)",
        design,
        unit: "ms",
        values: samples.map((intervals) => median(intervals)),
      });
      await record({
        measure: "Frame time, traffic animation (worst frame)",
        design,
        unit: "ms",
        values: samples.map((intervals) => Math.max(...intervals)),
      });
    });

    test("memory after a forced garbage collection", async () => {
      const { page, address } = suite.get();
      const cdp = await page.context().newCDPSession(page);
      const values = await repeat(RUNS, async () => {
        await openTime(page, address);
        return heapAfterCollection(cdp);
      });
      await record({ measure: "Heap after collection", design, unit: "MB", values });
    });
  });
}
