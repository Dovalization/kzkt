import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * What running the gate in somebody else's CI actually drags in.
 *
 * The package DIRECTORY is Apache-2.0 and that is a licence fact, settled by
 * Phase 22. This is the other one: a `kzkt check` that pulled React or a
 * renderer into a build pipeline would be a bad neighbour regardless of its
 * licence, and a directory boundary cannot catch a dependency added to the
 * package's own `package.json`.
 *
 * **Walked from the `bin`, not read off the manifest.** `zustand` IS a
 * dependency of the package — `design/store.ts` moved with its context in Phase
 * 22, and `reconcile.ts` genuinely needs it. What matters is that the COMMAND
 * never reaches it, which only the import graph can say. A manifest assertion
 * would have failed here and been wrong to.
 */

const PACKAGE = resolve(import.meta.dirname, "..", "..", "packages", "kzkt");

/** Anything that would make the CLI a bad citizen in a build pipeline. */
const UNWELCOME = ["react", "react-dom", "pixi.js", "zustand", "@prisma/client", "next"];

/**
 * Comments first, and the reason is a false positive this found on its first
 * run: a doc comment reading `distinguish "…" from "this tool is too old…"` is
 * an import statement to a regex and prose to everyone else.
 */
const withoutComments = (source: string): string =>
  source.replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/\/\/[^\n]*/g, "");

/** The trailing `;` is what separates a real import from a string in code. */
const IMPORT = /\bfrom\s+"([^"]+)";|\bimport\(\s*"([^"]+)"\s*\)/g;

const specifiersIn = (source: string): string[] =>
  [...withoutComments(source).matchAll(IMPORT)].flatMap((match) => {
    const specifier = match[1] ?? match[2];
    return specifier === undefined ? [] : [specifier];
  });

/** `kzkt/x/y` and `./y` both resolve to a file under the package's `src`. */
const fileFor = (specifier: string, from: string): string | undefined => {
  const base = specifier.startsWith("kzkt/")
    ? join(PACKAGE, "src", specifier.slice("kzkt/".length))
    : specifier.startsWith(".")
      ? resolve(dirname(from), specifier)
      : undefined;

  if (base === undefined) return undefined;
  return [base, `${base}.ts`, join(base, "index.ts")].find((candidate) => {
    try {
      readFileSync(candidate, "utf8");
      return true;
    } catch {
      return false;
    }
  });
};

/** Every module the entry point can reach, and every bare package it names. */
const reachableFrom = (entry: string): { files: Set<string>; packages: Set<string> } => {
  const files = new Set<string>();
  const packages = new Set<string>();

  const walk = (file: string): void => {
    if (files.has(file)) return;
    files.add(file);

    specifiersIn(readFileSync(file, "utf8")).forEach((specifier) => {
      const resolved = fileFor(specifier, file);
      if (resolved !== undefined) {
        walk(resolved);
        return;
      }
      // A bare specifier: `yaml`, `zod`, `node:fs`.
      if (!specifier.startsWith(".")) packages.add(specifier);
    });
  };

  walk(entry);
  return { files, packages };
};

describe("what `kzkt check` pulls in", () => {
  const reached = reachableFrom(join(PACKAGE, "src", "cli", "main.ts"));

  it("reaches a real slice of the engine, so the walk is not vacuous", () => {
    expect(reached.files.size).toBeGreaterThan(20);
    expect([...reached.files].some((each) => each.endsWith("solver/solve.ts"))).toBe(true);
  });

  UNWELCOME.forEach((name) => {
    it(`never reaches \`${name}\``, () => {
      expect(
        [...reached.packages].filter((each) => each === name || each.startsWith(`${name}/`)),
      ).toEqual([]);
    });
  });

  it("names only packages the manifest declares, or Node's own", () => {
    const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    const declared = new Set(Object.keys(manifest.dependencies));

    const undeclared = [...reached.packages].filter(
      (each) => !each.startsWith("node:") && !declared.has(each.split("/")[0] ?? each),
    );

    // An undeclared import is a package that resolves here and will not resolve
    // for whoever installs this from npm.
    expect(undeclared).toEqual([]);
  });

  it("does reach `zustand` from the engine's own entry, which is the point of walking", () => {
    // The assertion above is about the COMMAND. The package as a whole carries
    // zustand, and a manifest-level check would have called that a violation.
    const wholeEngine = reachableFrom(join(PACKAGE, "src", "design", "reconcile.ts"));
    expect([...wholeEngine.packages]).toContain("zustand/vanilla");
  });
});
