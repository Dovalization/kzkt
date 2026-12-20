import { expect, test } from "@playwright/test";

import { openTrafficDetails, openTrafficPanel } from "../journeys/board";
import { emptyWorkspace, openSharedPage, suiteState } from "../journeys/workspace";
import {
  arrangeTime,
  editToAnswer,
  headroomLadderRoundTrip,
  installStores,
  panAndZoomFrames,
  pauseAnimation,
  recordSolveTimings,
  selectNodeById,
  trafficDragLags,
} from "./interaction";
import { frameIntervals, median, openTime, record, repeat, seedStressDesign } from "./measure";

import type { Browser, Page, TestInfo } from "@playwright/test";

/**
 * The interactive measures of step 7, on the stress trees: pan and zoom, edit to answer, arrange,
 * the lag of a traffic drag, and the headroom ladder.
 *
 * The traffic animation is paused for each of them, so they measure the board and not the
 * animation, whose own frame time `open-and-frames.spec.ts` measures. Each tree seeds once in
 * `beforeAll`, and the workspace empties in `afterAll`. The same measures run again at 250 nodes
 * with the CPU slowed four times, as a stand-in for a slower laptop, with open time and the
 * animation's frame time as well.
 *
 * The measures run in order on the page that is already open, with no reload before them: an edit
 * writes the design, and a reload within half a second of a write opens it as "No branch main"
 * (A84). The ladder runs last, because once headroom is asked, every later edit solves one too.
 */
const TREE_SIZES = [25, 100, 250, 500] as const;
const RUNS = 5;
const SAMPLE_MS = 5_000;
// An App Server in each stress tree: `tree` in `tests/bench/designs.ts` makes node 1 one.
const EDITED_NODE = "n1";

interface SeededSuite {
  page: Page;
  address: string;
}

const openSeeded = async (
  browser: Browser,
  testInfo: TestInfo,
  design: string,
  cpuSlowdown: number,
): Promise<SeededSuite> => {
  const page = await openSharedPage(browser, testInfo);
  await page.addInitScript(recordSolveTimings);
  const address = await seedStressDesign(
    page,
    `docs/evidence/testbeds/product-audit/stress/${design}.design.yaml`,
  );
  if (cpuSlowdown > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuSlowdown });
  }
  return { page, address };
};

const showTrafficPanel = async (page: Page): Promise<void> => {
  if (await page.getByRole("region", { name: "Traffic" }).isVisible()) return;
  await openTrafficPanel(page);
};

const interactiveMeasures = (design: string, cpuSlowdown: number): void => {
  const label = cpuSlowdown > 1 ? `${design}, CPU slowed ${cpuSlowdown.toString()}×` : design;
  const suite = suiteState<SeededSuite>();

  test.beforeAll(async ({ browser }, testInfo) => {
    suite.set(await openSeeded(browser, testInfo, design, cpuSlowdown));
  });

  test.afterAll(async () => {
    const { page } = suite.get();
    await emptyWorkspace(page);
    await page.context().close();
  });

  if (cpuSlowdown > 1) {
    test("open time", async () => {
      const { page, address } = suite.get();
      const values = await repeat(RUNS, () => openTime(page, address));
      await record({ measure: "Open time", design: label, unit: "ms", values });
    });

    test("frame time, traffic animation", async () => {
      const { page, address } = suite.get();
      await openTime(page, address);
      const samples = await repeat(RUNS, () => frameIntervals(page, SAMPLE_MS));
      await record({
        measure: "Frame time, traffic animation (median frame)",
        design: label,
        unit: "ms",
        values: samples.map((intervals) => median(intervals)),
      });
      await record({
        measure: "Frame time, traffic animation (worst frame)",
        design: label,
        unit: "ms",
        values: samples.map((intervals) => Math.max(...intervals)),
      });
    });
  }

  test("pan and zoom, animation paused", async () => {
    const { page } = suite.get();
    await pauseAnimation(page);
    const samples = await repeat(RUNS, () => panAndZoomFrames(page, SAMPLE_MS));
    await record({
      measure: "Frame time, pan and zoom (median frame)",
      design: label,
      unit: "ms",
      values: samples.map((intervals) => median(intervals)),
    });
    await record({
      measure: "Frame time, pan and zoom (worst frame)",
      design: label,
      unit: "ms",
      values: samples.map((intervals) => Math.max(...intervals)),
    });
  });

  test("edit to answer", async () => {
    const { page } = suite.get();
    await pauseAnimation(page);
    await installStores(page);
    await selectNodeById(page, EDITED_NODE);
    await expect(page.getByRole("spinbutton", { name: /^Service time \(p50\)/ })).toBeVisible();

    const edit = { count: 0 };
    const runs = await repeat(RUNS, () => {
      edit.count += 1;
      return editToAnswer(page, edit.count % 2 === 0 ? 20 : 30);
    });
    await record({
      measure: "Edit to answer",
      design: label,
      unit: "ms",
      values: runs.map((run) => run.editToAnswer),
    });
    await record({
      measure: "Solve round trip",
      design: label,
      unit: "ms",
      values: runs.map((run) => run.roundTrip),
    });
  });

  test("arrange", async () => {
    const { page } = suite.get();
    await pauseAnimation(page);
    await installStores(page);
    const values = await repeat(RUNS, () => arrangeTime(page));
    await record({ measure: "Arrange", design: label, unit: "ms", values });
  });

  test("answer lag during a traffic drag", async () => {
    const { page } = suite.get();
    await pauseAnimation(page);
    await showTrafficPanel(page);

    const drags = await repeat(RUNS, () => trafficDragLags(page, SAMPLE_MS));
    await record({
      measure: "Answer lag, traffic drag (median)",
      design: label,
      unit: "ms",
      values: drags.map((drag) => median(drag.lags)),
    });
    await record({
      measure: "Answer lag, traffic drag (worst)",
      design: label,
      unit: "ms",
      values: drags.map((drag) => Math.max(...drag.lags)),
    });
  });

  test("headroom ladder", async () => {
    const { page } = suite.get();
    await pauseAnimation(page);
    await installStores(page);
    await showTrafficPanel(page);
    await openTrafficDetails(page);
    await page.getByRole("button", { name: "What breaks first?" }).click();
    await page.waitForFunction(() =>
      window.__solveTimings?.replies.some((reply) => reply.kind === "ladder"),
    );

    // Not 30 or 20: the edit to answer leaves one of them in place, and an edit to the same
    // value solves nothing.
    const edit = { count: 0 };
    const values = await repeat(RUNS, () => {
      edit.count += 1;
      return headroomLadderRoundTrip(page, EDITED_NODE, edit.count % 2 === 0 ? 50 : 40);
    });
    await record({ measure: "Headroom ladder round trip", design: label, unit: "ms", values });
  });
};

for (const size of TREE_SIZES) {
  test.describe(`a tree of ${size.toString()} nodes`, () => {
    interactiveMeasures(`tree-${size.toString()}`, 1);
  });
}

test.describe("a tree of 250 nodes, with the CPU slowed 4×", () => {
  interactiveMeasures("tree-250", 4);
});
