/**
 * The headroom ladder in headless Chromium: `readLadder` on the page's own thread, against the same
 * plan on pools of 1, 2, 4 and 6 workers, as `use-ladder-pool.ts` runs it. The median of five
 * ladders after one to warm each pool, in milliseconds. A pool whose reading differs from the
 * thread's says so. ADR-045, and `docs/evidence/scope-solver-speed.md` §6.
 *
 *   pnpm exec tsx docs/evidence/testbeds/ladder-pool/run.ts
 */
import { build } from "esbuild";
import { chromium } from "playwright";

const bundle = async (entry: string) =>
  (
    await build({
      entryPoints: [new URL(entry, import.meta.url).pathname],
      bundle: true,
      format: "iife",
      write: false,
      platform: "browser",
      target: "es2022",
      tsconfig: "tsconfig.json",
    })
  ).outputFiles[0]!.text;

const [page, worker] = await Promise.all([bundle("./page-entry.ts"), bundle("./worker-entry.ts")]);
const browser = await chromium.launch();
const tab = await browser.newPage();
await tab.goto("about:blank");
await tab.addScriptTag({ content: page });
const result = await tab.evaluate(async (workerCode) => {
  const url = URL.createObjectURL(new Blob([workerCode], { type: "text/javascript" }));
  return (globalThis as any).measure(url, [1, 2, 4, 6], 5);
}, worker);
console.log(`cores: ${result.cores}`);
console.table(result.rows);
await browser.close();
