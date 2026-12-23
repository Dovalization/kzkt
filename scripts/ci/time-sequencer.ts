import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { BaseSequencer } from "vitest/node";
import { z } from "zod";

import { assignShards, buildTimedFiles } from "./shard-by-time";

import type { TestFileEntry } from "./shard-by-time";
import type { TestSpecification } from "vitest/node";

const TestTimes = z.record(z.string(), z.number());

const durationsMsByPath = TestTimes.parse(
  JSON.parse(readFileSync(new URL("test-times.json", import.meta.url), "utf8")),
);

/** Vitest's own sequencer, with shards split by time and the longest files of each project first. */
export class TimeSequencer extends BaseSequencer {
  private describe(spec: TestSpecification): TestFileEntry {
    const path = relative(this.ctx.config.root, spec.moduleId).split(sep).join("/");
    const projectName = spec.project.name;

    return { key: `${projectName}:${path}`, projectName, path };
  }

  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard ?? { index: 1, count: 1 };
    const entries = files.map((spec) => this.describe(spec));
    const timedFiles = buildTimedFiles(entries, durationsMsByPath);
    const shardKeys = new Set(assignShards(timedFiles, count)[index - 1]);

    return files.filter((_, position) => shardKeys.has(entries[position]?.key ?? ""));
  }

  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const sorted = await super.sort(files);
    const entries = sorted.map((spec) => this.describe(spec));
    const timedFiles = buildTimedFiles(entries, durationsMsByPath);
    const ranked = sorted.map((spec, position) => ({
      spec,
      position,
      durationMs: timedFiles[position]?.durationMs ?? 0,
    }));

    // Vitest keeps each project's files together, so only the order inside a project changes.
    return ranked
      .sort((left, right) =>
        left.spec.project.name === right.spec.project.name
          ? right.durationMs - left.durationMs || left.position - right.position
          : left.position - right.position,
      )
      .map(({ spec }) => spec);
  }
}
