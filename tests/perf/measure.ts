import { expect, test } from "@playwright/test";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { CDPSession, Page } from "@playwright/test";

/**
 * The instruments of the step 7 measurements.
 *
 * A production build puts no store on `window`, so these read only what the browser can report:
 * the drawn canvas, animation frames, and the heap through the Chrome DevTools Protocol.
 */

export const RESULTS_FILE = "test-results/perf/results.jsonl";
export const ENVIRONMENT_FILE = "test-results/perf/environment.txt";

/** Writes the machine, the browser and the WebGL renderer of this run, for the top of the report. */
export const recordEnvironment = (description: string): void => {
  mkdirSync(dirname(ENVIRONMENT_FILE), { recursive: true });
  writeFileSync(ENVIRONMENT_FILE, description);
};

export interface Measurement {
  measure: string;
  design: string;
  unit: string;
  values: number[];
}

/** Appends a measurement to the results of this run, and attaches it to the test. */
export const record = async (measurement: Measurement): Promise<void> => {
  mkdirSync(dirname(RESULTS_FILE), { recursive: true });
  appendFileSync(RESULTS_FILE, `${JSON.stringify(measurement)}\n`);
  await test.info().attach(`${measurement.measure}, ${measurement.design}`, {
    body: JSON.stringify(measurement, null, 2),
    contentType: "application/json",
  });
};

/** Runs an action a number of times, one after another, and returns each result. */
export const repeat = async <Result>(
  times: number,
  action: () => Promise<Result>,
): Promise<Result[]> => (times <= 0 ? [] : [await action(), ...(await repeat(times - 1, action))]);

/** Waits until the board is drawn: its canvas exists and two frames have passed. */
export const waitForDrawnBoard = async (page: Page): Promise<void> => {
  await expect(page.locator(".board canvas")).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
};

/**
 * Imports a stress design through the design-file import, and returns its address.
 *
 * The same path as a user's, and the only one that works on a production build.
 */
export const seedStressDesign = async (page: Page, designFile: string): Promise<string> => {
  await page.goto("/designs/import");
  await page.getByRole("radio", { name: "Design file" }).click();
  await page.getByRole("textbox", { name: /design file/i }).fill(readFileSync(designFile, "utf8"));
  await page.getByRole("button", { name: "Save and open" }).click();
  await page.waitForURL(/\/designs\/local\//);
  await waitForDrawnBoard(page);
  // LightningFS saves its file index 500 ms after the last write, and the app never flushes it. A
  // reload before then opens the design as "No branch main" (A84).
  await page.waitForTimeout(2_000);
  return new URL(page.url()).pathname;
};

/** Milliseconds from the navigation to a drawn board, measured in the page. */
export const openTime = async (page: Page, address: string): Promise<number> => {
  await page.goto(address);
  await waitForDrawnBoard(page);
  return page.evaluate(() => performance.now());
};

/** The intervals between animation frames, in milliseconds, over a window of time. */
export const frameIntervals = (page: Page, durationMs: number): Promise<number[]> =>
  page.evaluate(
    (duration) =>
      new Promise<number[]>((resolve) => {
        const intervals: number[] = [];
        const start = performance.now();
        const clock = { previous: start };
        const onFrame = (now: number) => {
          intervals.push(now - clock.previous);
          clock.previous = now;
          if (now - start < duration) {
            requestAnimationFrame(onFrame);
            return;
          }
          // The first interval starts part of the way through a frame.
          resolve(intervals.slice(1));
        };
        requestAnimationFrame(onFrame);
      }),
    durationMs,
  );

/** The heap in megabytes, after a forced garbage collection. */
export const heapAfterCollection = async (cdp: CDPSession): Promise<number> => {
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  return usedSize / (1024 * 1024);
};

export const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? Number.NaN)
    : ((sorted[middle - 1] ?? Number.NaN) + (sorted[middle] ?? Number.NaN)) / 2;
};
