import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { findDiskReaders, parseNameStatus, selectChecks } from "../scripts/ci/select-checks";

import type { ChangedFile } from "../scripts/ci/select-checks";

const modified = (...paths: string[]): ChangedFile[] =>
  paths.map((path) => ({ path, kind: "modified" }));

describe("selectChecks", () => {
  it("runs the tests and stories related to changed code, the journeys and the build", () => {
    expect(selectChecks(modified("src/components/canvas/inspector/node-panel.tsx"))).toEqual({
      isProseOnly: false,
      unit: "related",
      stories: "related",
      journeys: "all",
      build: true,
      relatedFiles: ["src/components/canvas/inspector/node-panel.tsx"],
      unitRelatedFiles: ["src/components/canvas/inspector/node-panel.tsx"],
    });
  });

  it("runs only the checks of prose for a change of docs", () => {
    const selection = selectChecks(modified("docs/reference/UI.md", "README.md"));

    expect(selection).toMatchObject({ isProseOnly: true, unit: "none", stories: "none" });
    expect(selection).toMatchObject({ journeys: "none", build: false });
  });

  it("runs each suite whole for a file that no import reaches", () => {
    for (const path of [
      "src/app/globals.css",
      "packages/kzkt/registry/components/cache.yaml",
      "pnpm-lock.yaml",
      "vitest.config.ts",
      "tests/setup-dom.ts",
      ".github/workflows/check.yml",
    ]) {
      expect(selectChecks(modified(path)), path).toMatchObject({ unit: "all", stories: "all" });
    }
  });

  it("runs the stories whole, and no journey, for a change of the Storybook config", () => {
    expect(selectChecks(modified(".storybook/preview.tsx"))).toMatchObject({
      unit: "related",
      stories: "all",
      journeys: "none",
      build: false,
    });
  });

  it("runs no journey and no build for a change of a test or a story alone", () => {
    const selection = selectChecks(
      modified(
        "tests/components/health-cells.test.tsx",
        "src/stories/canvas/NodePanel.stories.tsx",
      ),
    );

    expect(selection).toMatchObject({ unit: "related", stories: "related" });
    expect(selection).toMatchObject({ journeys: "none", build: false });
  });

  it("runs the journeys, and nothing related, for a change of a journey", () => {
    expect(selectChecks(modified("tests/journeys/d5-fix.spec.ts"))).toMatchObject({
      unit: "none",
      stories: "none",
      journeys: "all",
      relatedFiles: [],
    });
  });

  it("starts no related run from a deleted file, which the typecheck covers", () => {
    const selection = selectChecks([{ path: "src/shared/lib/old.ts", kind: "deleted" }]);

    expect(selection).toMatchObject({ unit: "none", stories: "none", relatedFiles: [] });
    expect(selection.journeys).toBe("all");
  });

  it("runs each suite whole for a deleted file that is not code", () => {
    expect(selectChecks([{ path: "src/app/old.css", kind: "deleted" }])).toMatchObject({
      unit: "all",
      stories: "all",
    });
  });
});

describe("findDiskReaders", () => {
  const testSources = new Map([
    ["tests/docs/docs-links.test.ts", 'execFileSync("git", ["ls-files"])'],
    ["tests/fence.test.ts", 'readdirSync("src", { recursive: true, encoding: "utf8" })'],
    [
      "tests/event-simulation/error-table.ts",
      'new URL("../../docs/reference/MODEL.md", import.meta.url)',
    ],
    ["tests/adr-tables.test.ts", 'readdirSync(path.join(root, "docs/adr"))'],
    ["tests/cli/colour.test.ts", "mkdirSync(folder, { recursive: true })"],
    ["tests/solver.test.ts", 'import { solve } from "kzkt/simulation/solver/solve";'],
  ]);

  it("finds the tests that scan the tree for any change", () => {
    expect(findDiskReaders(["src/shared/lib/format.ts"], testSources)).toEqual([
      "tests/docs/docs-links.test.ts",
      "tests/fence.test.ts",
    ]);
  });

  it("finds a helper that names a changed file, and a test that names its folder", () => {
    expect(findDiskReaders(["docs/reference/MODEL.md"], testSources)).toContain(
      "tests/event-simulation/error-table.ts",
    );
    expect(findDiskReaders(["docs/adr/053-checks.md"], testSources)).toContain(
      "tests/adr-tables.test.ts",
    );
  });

  it("does not take a recursive mkdirSync for a scan of the tree", () => {
    expect(findDiskReaders(["src/shared/lib/format.ts"], testSources)).not.toContain(
      "tests/cli/colour.test.ts",
    );
  });

  it("runs the disk readers, and no story, for a change of prose", () => {
    const selection = selectChecks(modified("docs/reference/MODEL.md"), testSources);

    expect(selection).toMatchObject({ isProseOnly: true, unit: "related", stories: "none" });
    expect(selection.unitRelatedFiles).toContain("tests/event-simulation/error-table.ts");
  });
});

describe("a data file that only named readers read", () => {
  const LEGACY_LIST = "scripts/check-code-style.legacy.json";

  it("runs its readers, and no story, journey or build", () => {
    const testSources = new Map([
      ["scripts/check-code-style.test.ts", `const LEGACY_LIST = "${LEGACY_LIST}";`],
      ["tests/shared/format.test.ts", 'import { formatRate } from "@/shared/lib/format";'],
    ]);

    expect(selectChecks(modified(LEGACY_LIST), testSources)).toEqual({
      isProseOnly: false,
      unit: "related",
      stories: "none",
      journeys: "none",
      build: false,
      relatedFiles: [],
      unitRelatedFiles: ["scripts/check-code-style.test.ts"],
    });
  });

  it("is named by the check that reads it and by that check's test", () => {
    const readers = ["scripts/check-code-style.ts", "scripts/check-code-style.test.ts"];
    const testSources = new Map(readers.map((path) => [path, readFileSync(path, "utf8")]));

    expect(findDiskReaders([LEGACY_LIST], testSources)).toEqual(readers);
  });
});

describe("parseNameStatus", () => {
  it("reads additions, changes and deletions, and a rename as both", () => {
    const output = "A\tsrc/a.ts\nM\tsrc/b.ts\nD\tsrc/c.ts\nR087\tsrc/d.ts\tsrc/e.ts\n";

    expect(parseNameStatus(output)).toEqual([
      { path: "src/a.ts", kind: "added" },
      { path: "src/b.ts", kind: "modified" },
      { path: "src/c.ts", kind: "deleted" },
      { path: "src/d.ts", kind: "deleted" },
      { path: "src/e.ts", kind: "added" },
    ]);
  });
});
