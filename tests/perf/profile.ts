import { test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import type { CDPSession } from "@playwright/test";

/**
 * Where the main thread's time and the live heap go, for A82 and A85.
 *
 * A CPU profile covers the main thread only: the solve worker is a target of its own. The
 * production build minifies top-level names but keeps method names, and each line gives the chunk,
 * line and column, so a name that says nothing can be looked up in its chunk. The raw profiles load
 * in the DevTools Performance and Memory panels.
 */

export const PROFILE_DIR = "test-results/perf/profiles";

interface CallFrame {
  functionName: string;
  url: string;
  lineNumber: number;
  columnNumber: number;
}

interface CpuProfileNode {
  id: number;
  callFrame: CallFrame;
  children?: number[];
}

export interface CpuProfile {
  nodes: CpuProfileNode[];
  samples?: number[];
  timeDeltas?: number[];
}

interface HeapProfileNode {
  callFrame: CallFrame;
  selfSize: number;
  children: HeapProfileNode[];
}

export interface HeapProfile {
  head: HeapProfileNode;
}

interface Weighed {
  key: string;
  script: string;
  weight: number;
  callers: string[];
}

const CALLER_DEPTH = 4;

const frameKey = ({ functionName, url, lineNumber, columnNumber }: CallFrame): string => {
  const name = functionName === "" ? "(anonymous)" : functionName;
  return url === ""
    ? name
    : `${name} ${basename(url)}:${(lineNumber + 1).toString()}:${(columnNumber + 1).toString()}`;
};

const scriptOf = ({ url }: CallFrame): string => (url === "" ? "(no script)" : basename(url));

/** The heaviest keys, each with the callers of its heaviest single entry, and the heaviest scripts. */
const rank = (entries: readonly Weighed[], top: number, format: (weight: number) => string) => {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  const share = (weight: number) => `${((weight / total) * 100).toFixed(1).padStart(5)}%`;

  const byKey = new Map<string, { weight: number; heaviest: Weighed }>();
  const byScript = new Map<string, number>();
  for (const entry of entries) {
    const group = byKey.get(entry.key);
    byKey.set(entry.key, {
      weight: (group?.weight ?? 0) + entry.weight,
      heaviest: group && group.heaviest.weight >= entry.weight ? group.heaviest : entry,
    });
    byScript.set(entry.script, (byScript.get(entry.script) ?? 0) + entry.weight);
  }

  const keys = [...byKey.entries()]
    .sort(([, first], [, second]) => second.weight - first.weight)
    .slice(0, top)
    .map(
      ([key, group]) =>
        `${format(group.weight)} ${share(group.weight)}  ${key}\n${" ".repeat(20)}← ${group.heaviest.callers.join(" ← ")}`,
    );
  const scripts = [...byScript.entries()]
    .sort(([, first], [, second]) => second - first)
    .slice(0, 8)
    .map(([script, weight]) => `${format(weight)} ${share(weight)}  ${script}`);

  return { total, lines: ["By function, self:", ...keys, "", "By script, self:", ...scripts] };
};

export const summariseCpuProfile = (profile: CpuProfile, top: number): string => {
  const nodesById = new Map(profile.nodes.map((node) => [node.id, node]));
  const parents = new Map(
    profile.nodes.flatMap((node) =>
      (node.children ?? []).map((child) => [child, node.id] as const),
    ),
  );
  const callers = (nodeId: number, depth: number): string[] => {
    const parentId = parents.get(nodeId);
    const parent = parentId === undefined ? undefined : nodesById.get(parentId);
    return depth === 0 || !parent
      ? []
      : [frameKey(parent.callFrame), ...callers(parent.id, depth - 1)];
  };

  // Each sample is charged the time until the next one.
  const selfTime = new Map<number, number>();
  const deltas = profile.timeDeltas ?? [];
  (profile.samples ?? []).forEach((nodeId, index) => {
    selfTime.set(nodeId, (selfTime.get(nodeId) ?? 0) + (deltas[index + 1] ?? 0));
  });

  const entries = [...selfTime.entries()].flatMap(([nodeId, weight]) => {
    const node = nodesById.get(nodeId);
    return node
      ? [
          {
            key: frameKey(node.callFrame),
            script: scriptOf(node.callFrame),
            weight,
            callers: callers(nodeId, CALLER_DEPTH),
          },
        ]
      : [];
  });
  const milliseconds = (microseconds: number) =>
    `${(microseconds / 1000).toFixed(1).padStart(9)} ms`;
  const { total, lines } = rank(entries, top, milliseconds);
  return [`Sampled ${(total / 1000).toFixed(0)} ms of the main thread.`, "", ...lines].join("\n");
};

export const summariseHeapProfile = (profile: HeapProfile, top: number): string => {
  const flatten = (node: HeapProfileNode, callers: string[]): Weighed[] => {
    const key = frameKey(node.callFrame);
    return [
      { key, script: scriptOf(node.callFrame), weight: node.selfSize, callers },
      ...node.children.flatMap((child) => flatten(child, [key, ...callers].slice(0, CALLER_DEPTH))),
    ];
  };
  const megabytes = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(1).padStart(9)} MB`;
  const { total, lines } = rank(flatten(profile.head, []), top, megabytes);
  return [`Sampled ${megabytes(total).trim()} of live heap.`, "", ...lines].join("\n");
};

/** A CPU profile of the main thread while an action runs, sampled every 100 microseconds. */
export const cpuProfile = async (
  cdp: CDPSession,
  action: () => Promise<unknown>,
): Promise<CpuProfile> => {
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
  await cdp.send("Profiler.start");
  await action();
  const { profile } = await cdp.send("Profiler.stop");
  return profile;
};

/** Writes the raw profile and its summary, and attaches the summary to the test. */
export const recordProfile = async (
  name: string,
  extension: "cpuprofile" | "heapprofile",
  raw: CpuProfile | HeapProfile,
  summary: string,
): Promise<void> => {
  mkdirSync(PROFILE_DIR, { recursive: true });
  writeFileSync(`${PROFILE_DIR}/${name}.${extension}`, JSON.stringify(raw));
  writeFileSync(`${PROFILE_DIR}/${name}.txt`, summary);
  await test.info().attach(name, { body: summary, contentType: "text/plain" });
};
