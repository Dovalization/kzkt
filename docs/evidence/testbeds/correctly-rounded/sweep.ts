/**
 * One million seeded inputs to the correctly rounded `exp` and `log`, against `Math.exp` and
 * `Math.log` in Chromium, where both are correctly rounded, and then in Node, where both are fdlibm.
 * It also counts the inputs where the fast path fails its rounding test.
 * `docs/evidence/scope-correctly-rounded.md` §2 and §3.
 *
 *   pnpm exec tsx docs/evidence/testbeds/correctly-rounded/sweep.ts
 */
import { build } from "esbuild";
import { chromium } from "playwright";
const bundle = await build({
  entryPoints: [new URL("./sweep-entry.ts", import.meta.url).pathname],
  bundle: true,
  format: "iife",
  write: false,
  platform: "browser",
  target: "es2022",
  tsconfig: "tsconfig.json",
});
const code = bundle.outputFiles[0]!.text;
const browser = await chromium.launch();
const page = await browser.newPage();
await page.addScriptTag({ content: code });
console.log("chromium", JSON.stringify(await page.evaluate("sweep(1000000)")));
await browser.close();
new Function(code)();
console.log(
  "node (fast-path counts only; node Math is not CR)",
  JSON.stringify((globalThis as any).sweep(200000)),
);
