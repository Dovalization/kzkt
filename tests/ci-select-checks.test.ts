import { describe, expect, it } from "vitest";

import { parseNameStatus, selectChecks } from "../scripts/ci/select-checks";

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
