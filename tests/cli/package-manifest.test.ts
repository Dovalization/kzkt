import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Whether the published manifest points at anything the tarball contains.
 *
 * One manifest does two jobs, and they want opposite answers. The WORKSPACE
 * consumes the package as TypeScript source — `exports` maps `kzkt/design/design`
 * onto `./src/design/design.ts`, which is why `pnpm dev` needs no package build.
 * The TARBALL ships `dist` and `registry` and no `src` at all, because `files`
 * says so.
 *
 * Left alone, the src-shaped `exports` goes out in the tarball and every library
 * entry point resolves to a file that is not there — `ERR_MODULE_NOT_FOUND` for
 * anyone importing `kzkt`, while `npx kzkt` keeps working because `bin` points
 * into `dist`. That is a failure only a consumer sees, and only for the half of
 * the surface nobody here exercises.
 *
 * `publishConfig` is the seam: pnpm substitutes those fields into the manifest it
 * packs and drops the block itself. Verified by packing rather than assumed —
 * pnpm's own docs cover `main` and `typings` and do not mention `exports`.
 *
 * **The subpaths are deliberately not republished.** There are 58 of them in use
 * across the workspace, and publishing them would make every internal module
 * public API on a package whose curated surface is `src/index.ts`. In the tarball
 * the engine is one bundle behind one entry point; the subpath map is a workspace
 * mechanism, not a promise.
 */

const PACKAGE = resolve(import.meta.dirname, "..", "..", "packages", "kzkt");

interface Manifest {
  exports: Record<string, unknown>;
  main: string;
  bin: Record<string, string>;
  files: string[];
  publishConfig?: { exports?: Record<string, unknown> };
}

const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as Manifest;

/** What pnpm packs: `publishConfig`'s fields substituted, the block itself gone. */
const published: Manifest = { ...manifest, ...manifest.publishConfig };

/**
 * Every file path an `exports` value can name.
 *
 * A value is a path, or a conditions object nesting more of them — `types` and
 * `default` being the pair this package would grow first.
 */
const pathsIn = (value: unknown): string[] => {
  if (typeof value === "string") return [value];
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(pathsIn);
  return [];
};

const entryPointsOf = (each: Manifest): string[] => [
  ...pathsIn(each.exports),
  each.main,
  ...Object.values(each.bin),
];

/** `files` lists directories, so a path is shipped when one of them contains it. */
const isShipped = (path: string): boolean =>
  manifest.files.some((entry) => path.replace(/^\.\//, "").startsWith(`${entry}/`));

describe("what the published package points at", () => {
  it("ships every path the published manifest names", () => {
    expect(entryPointsOf(published).filter((each) => !isShipped(each))).toEqual([]);
  });

  it("discriminates — the workspace manifest would fail the same check", () => {
    // Without `publishConfig` this is what goes out, and it is the defect the
    // file exists for. If this ever passes, the check above proves nothing.
    expect(entryPointsOf(manifest).filter((each) => !isShipped(each))).not.toEqual([]);
  });

  it("keeps the workspace resolving to source, which is what needs no build", () => {
    expect(manifest.exports["."]).toBe("./src/index.ts");
    expect(manifest.exports["./simulation/*"]).toBe("./src/simulation/*.ts");
  });

  it("publishes the curated entry point and nothing beside it", () => {
    // `src/index.ts` names about twenty symbols on purpose. The workspace's 58
    // subpaths are not a public surface and must not become one by accident.
    expect(Object.keys(published.exports)).toEqual(["."]);
  });
});
