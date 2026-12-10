/**
 * Bundles the engine and its command line into runnable JavaScript.
 *
 * The package is TypeScript source on disk — which is what the app consumes,
 * through the workspace — and TypeScript source is not what `npx kzkt check`
 * can run. Node strips types natively now, but it still resolves imports the
 * way ESM does, and every import in here is extensionless because a bundler has
 * always been on the other side of them.
 *
 * So the published artefact is bundled rather than transpiled file-by-file:
 * `tsc` would emit the same extensionless specifiers and the same unresolvable
 * `kzkt/*` self-references, and fixing those would mean writing the source for
 * the publish step rather than for the app.
 *
 * `yaml` and `zod` stay external — they are declared dependencies and inlining
 * a dependency is how two copies of a schema library end up in one process.
 */
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE = join(ROOT, "packages", "kzkt");
const OUT = join(PACKAGE, "dist");

const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as {
  dependencies: Record<string, string>;
};

const shared = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: Object.keys(manifest.dependencies),
  // The alias the app and the package both use to refer to the package.
  alias: { kzkt: join(PACKAGE, "src") },
  logLevel: "warning",
} as const;

mkdirSync(OUT, { recursive: true });

await build({
  ...shared,
  entryPoints: [join(PACKAGE, "src", "cli", "entry.ts")],
  outfile: join(OUT, "kzkt.js"),
});
await build({
  ...shared,
  entryPoints: [join(PACKAGE, "src", "index.ts")],
  outfile: join(OUT, "index.js"),
});

// The shebang esbuild will not add for us.
const cli = join(OUT, "kzkt.js");
writeFileSync(cli, `#!/usr/bin/env node\n${readFileSync(cli, "utf8")}`, "utf8");

/*
 * The command line as one file with its dependencies inside, for a user who
 * downloads it from a release and runs it with `node`: no install, no
 * package manager. Outside `dist`, so the tarball does not carry it twice.
 * `yaml` is CommonJS and calls `require("process")`, which an ES module
 * cannot do without the `require` the banner makes.
 */
const STANDALONE = join(PACKAGE, "standalone", "kzkt.mjs");
await build({
  ...shared,
  external: [],
  entryPoints: [join(PACKAGE, "src", "cli", "entry.ts")],
  outfile: STANDALONE,
  banner: {
    js: `#!/usr/bin/env node\nimport { createRequire } from "node:module";\nconst require = createRequire(import.meta.url);`,
  },
});

console.log(`kzkt: bundled -> packages/kzkt/dist/ and packages/kzkt/standalone/kzkt.mjs`);
