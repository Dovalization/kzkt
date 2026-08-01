import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { runChecks } from "./check-code-style";

/**
 * The adversarial suite: **correct** code that stresses every heuristic.
 *
 * Rules here are regex and AST patterns, so each one risks testing a proxy for
 * what it cares about rather than the thing itself — "has a `<form>`" for "is a
 * real form", "named `ok`" for "wrong Result shape", "starts with Load" for
 * "restates the line below". Every one of those shipped, and every one flagged
 * correct code.
 *
 * A rule that cries wolf gets disabled, so a false positive is not a smaller
 * bug than a miss — it is the one that costs the whole checker. Each `it` below
 * pairs a correct construct with the wrong construct it resembles, because a
 * rule that fires on neither is just as broken as one that fires on both.
 */

function createRepo(): string {
  return mkdtempSync(path.join(tmpdir(), "sdc-false-positives-"));
}

function writeRepoFile(repoRoot: string, filePath: string, content: string): void {
  const absolutePath = path.join(repoRoot, filePath);
  mkdirSync(path.dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content, "utf-8");
}

const findingsFor = (repoRoot: string, ruleId: string) =>
  runChecks({ repoRoot }).filter((finding) => finding.ruleId === ruleId);

describe("CS005 — narration comments", () => {
  it("keeps a comment that explains why, even when it opens with a narration verb", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/engine/notes.ts",
      `
// Load-bearing: the registry is validated at build time, so this second parse
// exists only to keep the generated module untrusted input.
export const NOTE = 1;
`.trim(),
    );

    expect(findingsFor(repoRoot, "CS005")).toEqual([]);
  });

  it("still flags a comment that restates the line below it", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/engine/narrate.ts",
      `
// Load the registry
loadRegistry();
`.trim(),
    );

    expect(findingsFor(repoRoot, "CS005")).toEqual([
      expect.objectContaining({ ruleId: "CS005", line: 1 }),
    ]);
  });
});

describe("CS009 — magic timer literals", () => {
  it("allows setTimeout(fn, 0), which is a defer idiom rather than a duration", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/defer.ts",
      `
export function deferToNextTask(run: () => void): void {
  setTimeout(run, 0);
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "CS009")).toEqual([]);
  });

  it("still flags a real unexplained duration", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/poll.ts",
      `
export function poll(run: () => void): void {
  setInterval(run, 30000);
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "CS009")).toEqual([expect.objectContaining({ ruleId: "CS009" })]);
  });
});

describe("ZD001 — raw JSON at a boundary", () => {
  it("allows a .json() that is parsed in the same expression", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/parse-response.ts",
      `
import { z } from "zod";

const Payload = z.object({ id: z.string() });

export async function readPayload(response: Response): Promise<{ id: string }> {
  return Payload.parse(await response.json());
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "ZD001")).toEqual([]);
  });

  it("still flags JSON that reaches product code unparsed", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/raw-json.ts",
      `
export async function readThing(response: Response) {
  const body = await response.json();
  return body.id;
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "ZD001")).toEqual([expect.objectContaining({ ruleId: "ZD001" })]);
  });
});

describe("ST001 — store subscriptions", () => {
  it("leaves the handle accessor alone, which does not subscribe at all", () => {
    // The gap this rule shipped with: it was written against a guessed API and
    // flagged every argument-less `useSceneStore()`. That name belongs to the
    // non-subscribing handle, so the rule fired on the pattern it wants.
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/save.tsx",
      `
"use client";

export function Save() {
  const store = useSceneStore();
  const handleClick = () => persist(store.getState().scene);
  return <button onClick={handleClick}>Save</button>;
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "ST001")).toEqual([]);
  });

  it("leaves a narrow selector alone", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/count.tsx",
      `
"use client";

export function Count() {
  const total = useScene((state) => state.scene.nodes.length);
  return <span>{total}</span>;
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "ST001")).toEqual([]);
  });

  it("still flags a subscription to the whole document", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/whole.tsx",
      `
"use client";

export function Whole() {
  const scene = useScene((state) => state.scene);
  return <span>{scene.title}</span>;
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "ST001")).toEqual([
      expect.objectContaining({ ruleId: "ST001", path: "src/components/whole.tsx" }),
    ]);
  });

  it("still flags a selectorless useStore", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/all.tsx",
      `
"use client";

export function All() {
  const state = useStore(sceneStore);
  return <span>{state.scene.title}</span>;
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "ST001")).toEqual([
      expect.objectContaining({ ruleId: "ST001", path: "src/components/all.tsx" }),
    ]);
  });
});

describe("ST003 — manual pending state", () => {
  const twoComponents = `
"use client";

import { useTransition } from "react";

export function Saver() {
  const [isPending, startTransition] = useTransition();
  const handleClick = () => startTransition(async () => save());
  return <button onClick={handleClick}>{isPending ? "Saving" : "Save"}</button>;
}

export function Loader() {
  async function load() {
    setLoading(true);
    await fetchThing();
    setLoading(false);
  }
  return <button onClick={load}>Load</button>;
}
`.trim();

  it("does not let one component's useTransition excuse another's manual flag", () => {
    // The gap this rule shipped with: the bail-out was file-level, so `Saver`
    // adopting a transition silently exempted `Loader` from the rule. A file
    // with two components is the normal case, not an edge one.
    const repoRoot = createRepo();
    writeRepoFile(repoRoot, "src/components/two-components.tsx", twoComponents);

    expect(findingsFor(repoRoot, "ST003")).toEqual([
      expect.objectContaining({ ruleId: "ST003", path: "src/components/two-components.tsx" }),
    ]);
  });

  it("leaves a component that does drive its pending state through a transition", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/saver.tsx",
      `
"use client";

import { useTransition } from "react";

export function Saver() {
  const [isPending, startTransition] = useTransition();

  async function persist() {
    await save();
  }

  const handleClick = () => startTransition(persist);
  return <button onClick={handleClick}>{isPending ? "Saving" : "Save"}</button>;
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "ST003")).toEqual([]);
  });

  it("flags a lone component that hand-rolls pending state", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/loader.tsx",
      `
"use client";

export function Loader() {
  async function load() {
    setLoading(true);
    await fetchThing();
    setLoading(false);
  }
  return <button onClick={load}>Load</button>;
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "ST003")).toEqual([expect.objectContaining({ ruleId: "ST003" })]);
  });
});

describe("PR003 — boolean local names", () => {
  it("accepts a third-person verb phrase, which reads as a predicate", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/engine/rates.ts",
      `
export function rateOf(share: number): number {
  const scalesWithTraffic = share > 0;
  return scalesWithTraffic ? share : 0;
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "PR003")).toEqual([]);
  });

  it("still flags a bare noun, which does not", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/engine/check.ts",
      `
export function check(count: number): boolean {
  const validation = count > 3;
  return validation;
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "PR003")).toEqual([expect.objectContaining({ ruleId: "PR003" })]);
  });

  /**
   * The regression from generalising the verb list to "a word ending in `s`,
   * then a capital". English marks a plural noun and a third-person verb the
   * same way, so `portsOf` matched, `isBooleanCallName` called it
   * boolean-returning, and a `string[]` local became a PR003 violation in a
   * rule path the change was not aimed at.
   */
  it("does not mistake a plural-noun accessor for a boolean-returning call", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/engine/ports.ts",
      `
export function portsFor(nodeId: string): string[] {
  const keys = portsOf(nodeId);
  return keys ?? [];
}
`.trim(),
    );

    expect(findingsFor(repoRoot, "PR003")).toEqual([]);
  });
});
