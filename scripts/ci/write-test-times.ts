import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { stripVTControlCharacters } from "node:util";

/**
 * Rewrites `test-times.json` from the log of a run that ran each suite whole, such as the run of
 * `check.yml` on a push to `main`:
 *
 *   gh run view <run id> --log > run.log
 *   node scripts/ci/write-test-times.ts run.log
 *
 * It reads the line that Vitest's default reporter prints for each file, as
 * `✓ <project> <path> (<count> tests) <time>ms`. Run it when one shard of a job takes clearly
 * longer than the others. A list that is out of date moves files between shards and loses none.
 */

const FILE_LINE =
  /[✓✗×↓]\s+\S+(?: \(\w+\))?\s+(\S+\.(?:test\.tsx?|stories\.tsx))\s+\(\d+ tests?[^)]*\)\s+(\d+)ms/;
const ROUNDING_MS = 10;

const LIST_PATH = new URL("test-times.json", import.meta.url);

/** The time of each test file in a log, by its path. A file that ran twice keeps the longer time. */
export const readTestTimes = (log: string): Record<string, number> => {
  const durationsMsByPath = new Map<string, number>();

  stripVTControlCharacters(log)
    .split("\n")
    .forEach((line) => {
      const match = FILE_LINE.exec(line);
      if (!match?.[1] || !match[2]) return;

      const durationMs = Math.round(Number(match[2]) / ROUNDING_MS) * ROUNDING_MS;
      durationsMsByPath.set(match[1], Math.max(durationMs, durationsMsByPath.get(match[1]) ?? 0));
    });

  return Object.fromEntries(
    [...durationsMsByPath].sort(([left], [right]) => (left < right ? -1 : 1)),
  );
};

const main = (): void => {
  const logs = process.argv.slice(2).map((path) => readFileSync(path, "utf8"));
  const durationsMsByPath = readTestTimes(logs.join("\n"));
  const fileCount = Object.keys(durationsMsByPath).length;
  if (fileCount === 0) {
    process.stderr.write("No file times in these logs: is it the default reporter of Vitest?\n");
    process.exit(1);
  }

  writeFileSync(LIST_PATH, `${JSON.stringify(durationsMsByPath, null, 2)}\n`);
  process.stdout.write(`${fileCount} files in scripts/ci/test-times.json\n`);
};

if (import.meta.url === `file://${process.argv[1]}`) main();
