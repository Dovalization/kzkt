import { expect, test } from "@playwright/test";

import { emptyWorkspace, openSharedPage, suiteState } from "../journeys/workspace";
import {
  editToAnswer,
  installStores,
  pauseAnimation,
  recordSolveTimings,
  selectNodeById,
} from "./interaction";
import { seedStressDesign, waitForDrawnBoard } from "./measure";
import { cpuProfile, recordProfile, summariseCpuProfile, summariseHeapProfile } from "./profile";

import type { CDPSession, Page } from "@playwright/test";

/**
 * The A82 profile: where the main thread's time and the live heap go at 250 nodes.
 *
 * Four CPU profiles — the three kinds of long frame that A85 found, the traffic animation, a zoom
 * and an edit, and a pan, to see whether a pan is one too — and one sample of the live heap. The heap is sampled first, while the design
 * opens, because a sample covers only what is allocated while it runs.
 */
const DESIGN = "tree-250";
// An App Server in each stress tree: `tree` in `tests/bench/designs.ts` makes node 1 one.
const EDITED_NODE = "n1";
const TOP = 25;

interface ProfiledSuite {
  page: Page;
  address: string;
  cdp: CDPSession;
}

const suite = suiteState<ProfiledSuite>();

test.beforeAll(async ({ browser }, testInfo) => {
  const page = await openSharedPage(browser, testInfo);
  await page.addInitScript(recordSolveTimings);
  const address = await seedStressDesign(
    page,
    `docs/evidence/testbeds/product-audit/stress/${DESIGN}.design.yaml`,
  );
  const cdp = await page.context().newCDPSession(page);
  suite.set({ page, address, cdp });
});

test.afterAll(async () => {
  const { page } = suite.get();
  await emptyWorkspace(page);
  await page.context().close();
});

test("the live heap, sampled while the design opens", async () => {
  const { page, address, cdp } = suite.get();
  await page.goto("/designs");
  const designLink = page.locator(`a[href^="${address}"]`).first();
  await expect(designLink).toBeVisible();

  await cdp.send("HeapProfiler.enable");
  await cdp.send("HeapProfiler.startSampling", { samplingInterval: 32_768 });
  await designLink.click();
  await waitForDrawnBoard(page);
  await page.waitForTimeout(3_000);
  await cdp.send("HeapProfiler.collectGarbage");
  const { profile } = await cdp.send("HeapProfiler.getSamplingProfile");
  await cdp.send("HeapProfiler.stopSampling");

  await recordProfile("heap-live", "heapprofile", profile, summariseHeapProfile(profile, TOP));
});

test("a CPU profile of the traffic animation", async () => {
  const { page, cdp } = suite.get();
  const profile = await cpuProfile(cdp, () => page.waitForTimeout(2_000));
  await recordProfile("cpu-animation", "cpuprofile", profile, summariseCpuProfile(profile, TOP));
});

/**
 * Puts the mouse over the canvas, then returns four wheel steps, 600 ms apart, each one undoing
 * the one before. A plain wheel pans, and a wheel with Control zooms.
 */
const wheelSteps = async (
  page: Page,
  delta: { x: number; y: number },
  withControl: boolean,
): Promise<() => Promise<void>> => {
  const box = await page.locator(".board canvas").boundingBox();
  if (!box) throw new Error("The board has no canvas");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const step = { count: 0 };
  const next = async (): Promise<void> => {
    if (step.count === 4) return;
    const sign = step.count % 2 === 0 ? 1 : -1;
    if (withControl) await page.keyboard.down("Control");
    await page.mouse.wheel(delta.x * sign, delta.y * sign);
    if (withControl) await page.keyboard.up("Control");
    await page.waitForTimeout(600);
    step.count += 1;
    await next();
  };
  return next;
};

test("a CPU profile of a pan", async () => {
  const { page, cdp } = suite.get();
  await pauseAnimation(page);
  const pan = await wheelSteps(page, { x: 120, y: 0 }, false);
  const profile = await cpuProfile(cdp, pan);
  await recordProfile("cpu-pan", "cpuprofile", profile, summariseCpuProfile(profile, TOP));
});

test("a CPU profile of a zoom", async () => {
  const { page, cdp } = suite.get();
  await pauseAnimation(page);
  const zoom = await wheelSteps(page, { x: 0, y: -120 }, true);
  const profile = await cpuProfile(cdp, zoom);
  await recordProfile("cpu-zoom", "cpuprofile", profile, summariseCpuProfile(profile, TOP));
});

test("a CPU profile of an edit", async () => {
  const { page, cdp } = suite.get();
  await pauseAnimation(page);
  await installStores(page);
  await selectNodeById(page, EDITED_NODE);
  await expect(page.getByRole("spinbutton", { name: /^Service time \(p50\)/ })).toBeVisible();

  const profile = await cpuProfile(cdp, async () => {
    await editToAnswer(page, 30);
    await editToAnswer(page, 20);
  });
  await recordProfile("cpu-edit", "cpuprofile", profile, summariseCpuProfile(profile, TOP));
});
