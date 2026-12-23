import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { assignShards, buildTimedFiles, FILE_START_MS } from "../scripts/ci/shard-by-time";

import type { TestFileEntry } from "../scripts/ci/shard-by-time";

const durationsMsByPath = JSON.parse(
  readFileSync(new URL("../scripts/ci/test-times.json", import.meta.url), "utf8"),
) as Record<string, number>;

const describeFile = (path: string): TestFileEntry => {
  const projectName = path.endsWith(".stories.tsx")
    ? "stories"
    : path.endsWith(".tsx")
      ? "dom"
      : "node";

  return { key: `${projectName}:${path}`, projectName, path };
};

const UNLISTED_PATH = "tests/a-file-that-the-list-does-not-name.test.ts";
const entries = [...Object.keys(durationsMsByPath), UNLISTED_PATH].map(describeFile);
const timedFiles = buildTimedFiles(entries, durationsMsByPath);

describe("assignShards", () => {
  it.each([1, 2, 3, 4])("puts each file in exactly one of %i shards", (shardCount) => {
    const shards = assignShards(timedFiles, shardCount);

    expect(shards).toHaveLength(shardCount);
    expect(shards.flat().sort()).toEqual(entries.map((entry) => entry.key).sort());
  });

  it("runs a file that the list does not name, at the median time of its project", () => {
    const files = buildTimedFiles(
      ["tests/a.test.ts", "tests/b.test.ts", "tests/c.test.ts"].map(describeFile),
      { "tests/a.test.ts": 100, "tests/b.test.ts": 300 },
    );

    expect(files.map((file) => file.durationMs - FILE_START_MS)).toEqual([100, 300, 200]);
    expect(
      assignShards(timedFiles, 3).filter((keys) => keys.includes(`node:${UNLISTED_PATH}`)),
    ).toHaveLength(1);
  });

  it("ignores a name in the list that no file has any more", () => {
    const withoutFirst = entries.slice(1);
    const shards = assignShards(buildTimedFiles(withoutFirst, durationsMsByPath), 3);

    expect(shards.flat().sort()).toEqual(withoutFirst.map((entry) => entry.key).sort());
  });

  it("gives each machine the same split, whatever order the files come in", () => {
    const reversed = [...timedFiles].reverse();

    expect(assignShards(reversed, 3)).toEqual(assignShards(timedFiles, 3));
  });

  it("keeps the shards within the time of the longest file of each other", () => {
    const durationMsByKey = new Map(timedFiles.map((file) => [file.key, file.durationMs]));
    const totalsMs = assignShards(timedFiles, 3).map((keys) =>
      keys.reduce((total, key) => total + (durationMsByKey.get(key) ?? 0), 0),
    );
    const longestMs = Math.max(...timedFiles.map((file) => file.durationMs));

    expect(Math.max(...totalsMs) - Math.min(...totalsMs)).toBeLessThanOrEqual(longestMs);
  });
});
