/**
 * Which test files each shard of a CI run takes, from the time that each file took on CI. Vitest
 * splits shards by the count of files, so two slow files can land in one shard and hold the whole
 * run. Here the longest file goes first, onto the shard with the least time so far.
 *
 * `test-times.json` gives the times, and `write-test-times.ts` rewrites it. The list only moves
 * files between shards: a file that it does not name takes the median time of its project, and a
 * name that no file has any more is ignored. So an old list costs balance, never a test.
 */

export interface TestFileEntry {
  /** `<project>:<path>`, because the same path can be a test of two projects. */
  readonly key: string;
  readonly projectName: string;
  /** From the root of the repository, with forward slashes. */
  readonly path: string;
}

export interface TimedTestFile {
  readonly key: string;
  readonly durationMs: number;
}

/** What a file costs before its first test: the import, the environment and the setup files. */
export const FILE_START_MS = 700;

const getMedianMs = (durationsMs: readonly number[]): number | undefined => {
  const sorted = [...durationsMs].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return undefined;

  return sorted.length % 2 === 1
    ? sorted[middle]
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

/** Each file with its time from the list, or the median of its project for a file the list does not name. */
export const buildTimedFiles = (
  entries: readonly TestFileEntry[],
  durationsMsByPath: Readonly<Record<string, number>>,
): TimedTestFile[] => {
  const findListedMs = (entry: TestFileEntry): number | undefined => durationsMsByPath[entry.path];
  const overallMedianMs = getMedianMs(entries.flatMap((entry) => findListedMs(entry) ?? [])) ?? 0;
  const medianMsByProject = new Map(
    [...new Set(entries.map((entry) => entry.projectName))].map((projectName) => [
      projectName,
      getMedianMs(
        entries
          .filter((entry) => entry.projectName === projectName)
          .flatMap((entry) => findListedMs(entry) ?? []),
      ) ?? overallMedianMs,
    ]),
  );

  return entries.map((entry) => ({
    key: entry.key,
    durationMs:
      FILE_START_MS + (findListedMs(entry) ?? medianMsByProject.get(entry.projectName) ?? 0),
  }));
};

const compareKeys = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

/**
 * The keys of each shard, longest file first onto the shard with the least time so far. The result
 * depends only on the files and their times, not on the order they come in, so each machine of a
 * run computes the same split and each file lands in exactly one shard.
 */
export const assignShards = (files: readonly TimedTestFile[], shardCount: number): string[][] => {
  const shards = Array.from({ length: shardCount }, () => ({ keys: [] as string[], totalMs: 0 }));
  const longestFirst = [...files].sort(
    (left, right) => right.durationMs - left.durationMs || compareKeys(left.key, right.key),
  );

  longestFirst.forEach((file) => {
    const lightest = shards.reduce((least, shard) =>
      shard.totalMs < least.totalMs ? shard : least,
    );
    lightest.keys.push(file.key);
    lightest.totalMs += file.durationMs;
  });

  return shards.map((shard) => shard.keys);
};
