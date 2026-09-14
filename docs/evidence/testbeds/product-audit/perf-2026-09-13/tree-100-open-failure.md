# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: open-and-frames.spec.ts >> a tree of 100 nodes >> open time
- Location: tests/perf/open-and-frames.spec.ts:61:5

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('.board canvas')
Expected: visible
Timeout: 120000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" with timeout 120000ms
  - waiting for locator('.board canvas')

```

```yaml
- alert
- region "Notifications":
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
    - dialog "No branch main":
        - heading "No branch main" [level=2]
        - paragraph: Opened the default branch instead.
- paragraph: This browser has no design called stress-a-tree-of-100-nodes.
- paragraph: A local design lives in one browser. If you cleared this browser’s storage, or opened this link somewhere else, there is nothing here to show.
```

# Test source

```ts
  1   | import { expect, test } from "@playwright/test";
  2   | import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
  3   | import { dirname } from "node:path";
  4   |
  5   | import type { CDPSession, Page } from "@playwright/test";
  6   |
  7   | /**
  8   |  * The instruments of the step 7 measurements.
  9   |  *
  10  |  * A production build puts no store on `window`, so these read only what the browser can report:
  11  |  * the drawn canvas, animation frames, and the heap through the Chrome DevTools Protocol.
  12  |  */
  13  |
  14  | export const RESULTS_FILE = "test-results/perf/results.jsonl";
  15  | export const ENVIRONMENT_FILE = "test-results/perf/environment.txt";
  16  |
  17  | /** Writes the machine, the browser and the WebGL renderer of this run, for the top of the report. */
  18  | export const recordEnvironment = (description: string): void => {
  19  |   mkdirSync(dirname(ENVIRONMENT_FILE), { recursive: true });
  20  |   writeFileSync(ENVIRONMENT_FILE, description);
  21  | };
  22  |
  23  | export interface Measurement {
  24  |   measure: string;
  25  |   design: string;
  26  |   unit: string;
  27  |   values: number[];
  28  | }
  29  |
  30  | /** Appends a measurement to the results of this run, and attaches it to the test. */
  31  | export const record = async (measurement: Measurement): Promise<void> => {
  32  |   mkdirSync(dirname(RESULTS_FILE), { recursive: true });
  33  |   appendFileSync(RESULTS_FILE, `${JSON.stringify(measurement)}\n`);
  34  |   await test.info().attach(`${measurement.measure}, ${measurement.design}`, {
  35  |     body: JSON.stringify(measurement, null, 2),
  36  |     contentType: "application/json",
  37  |   });
  38  | };
  39  |
  40  | /** Runs an action a number of times, one after another, and returns each result. */
  41  | export const repeat = async <Result>(
  42  |   times: number,
  43  |   action: () => Promise<Result>,
  44  | ): Promise<Result[]> => (times <= 0 ? [] : [await action(), ...(await repeat(times - 1, action))]);
  45  |
  46  | /** Waits until the board is drawn: its canvas exists and two frames have passed. */
  47  | export const waitForDrawnBoard = async (page: Page): Promise<void> => {
> 48  |   await expect(page.locator(".board canvas")).toBeVisible();
      |                                               ^ Error: expect(locator).toBeVisible() failed
  49  |   await page.evaluate(
  50  |     () =>
  51  |       new Promise<void>((resolve) => {
  52  |         requestAnimationFrame(() => {
  53  |           requestAnimationFrame(() => {
  54  |             resolve();
  55  |           });
  56  |         });
  57  |       }),
  58  |   );
  59  | };
  60  |
  61  | /**
  62  |  * Imports a stress design through the design-file import, and returns its address.
  63  |  *
  64  |  * The same path as a user's, and the only one that works on a production build.
  65  |  */
  66  | export const seedStressDesign = async (page: Page, designFile: string): Promise<string> => {
  67  |   await page.goto("/designs/import");
  68  |   await page.getByRole("radio", { name: "Design file" }).click();
  69  |   await page.getByRole("textbox", { name: /design file/i }).fill(readFileSync(designFile, "utf8"));
  70  |   await page.getByRole("button", { name: "Save and open" }).click();
  71  |   await page.waitForURL(/\/designs\/local\//);
  72  |   await waitForDrawnBoard(page);
  73  |   return new URL(page.url()).pathname;
  74  | };
  75  |
  76  | /** Milliseconds from the navigation to a drawn board, measured in the page. */
  77  | export const openTime = async (page: Page, address: string): Promise<number> => {
  78  |   await page.goto(address);
  79  |   await waitForDrawnBoard(page);
  80  |   return page.evaluate(() => performance.now());
  81  | };
  82  |
  83  | /** The intervals between animation frames, in milliseconds, over a window of time. */
  84  | export const frameIntervals = (page: Page, durationMs: number): Promise<number[]> =>
  85  |   page.evaluate(
  86  |     (duration) =>
  87  |       new Promise<number[]>((resolve) => {
  88  |         const intervals: number[] = [];
  89  |         const start = performance.now();
  90  |         const clock = { previous: start };
  91  |         const onFrame = (now: number) => {
  92  |           intervals.push(now - clock.previous);
  93  |           clock.previous = now;
  94  |           if (now - start < duration) {
  95  |             requestAnimationFrame(onFrame);
  96  |             return;
  97  |           }
  98  |           // The first interval starts part of the way through a frame.
  99  |           resolve(intervals.slice(1));
  100 |         };
  101 |         requestAnimationFrame(onFrame);
  102 |       }),
  103 |     durationMs,
  104 |   );
  105 |
  106 | /** The heap in megabytes, after a forced garbage collection. */
  107 | export const heapAfterCollection = async (cdp: CDPSession): Promise<number> => {
  108 |   await cdp.send("HeapProfiler.collectGarbage");
  109 |   const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  110 |   return usedSize / (1024 * 1024);
  111 | };
  112 |
  113 | export const median = (values: readonly number[]): number => {
  114 |   const sorted = [...values].sort((first, second) => first - second);
  115 |   const middle = Math.floor(sorted.length / 2);
  116 |   return sorted.length % 2 === 1
  117 |     ? (sorted[middle] ?? Number.NaN)
  118 |     : ((sorted[middle - 1] ?? Number.NaN) + (sorted[middle] ?? Number.NaN)) / 2;
  119 | };
  120 |
```
