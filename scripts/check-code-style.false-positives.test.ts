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
  return mkdtempSync(path.join(tmpdir(), "kzkt-false-positives-"));
}

function writeRepoFile(repoRoot: string, filePath: string, content: string): void {
  const absolutePath = path.join(repoRoot, filePath);
  mkdirSync(path.dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content, "utf-8");
}

const findingsAt = (repoRoot: string, ruleId: string) =>
  runChecks({ repoRoot }).filter((finding) => finding.ruleId === ruleId);

describe("CS013 — comment path references", () => {
  it("keeps every backticked thing that is not a path into this repo", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/notes.ts",
      `
/**
 * Built on \`zustand/vanilla\` rather than \`create\`, and \`next/server\` is
 * resolved through an export condition. The tail is \`q^(1/N)\`, utilisation is
 * \`offered / (replicas × replicaCapacityRps)\`, the route is \`/designs\`, the class
 * is \`dark:hover:bg-muted/50\`, the scoped package is \`@vercel/functions\`, the sibling is
 * \`../workload\`, and the icon glob is \`dist/esm/icons/*.mjs\`.
 *
 * A known root is not enough on its own: \`simulation/output.ts and its twin\`
 * is a sentence, and \`design / 2\` is arithmetic.
 */
export const NOTE = 1;
`.trim(),
    );

    expect(findingsAt(repoRoot, "CS013")).toEqual([]);
  });

  it("keeps the English word `any`, which is not an assertion", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/auth/notice.tsx",
      `
export function Notice() {
  return (
    <p>
      Signs in as any address, with no password. The options are: any of them.
    </p>
  );
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "CS001")).toEqual([]);
  });

  it("still catches an assertion that resembles it", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/loose.ts",
      `
export const widen = (value: unknown) => value as any;
export const also = (value: any) => value;
export const inList: any[] = [];
`.trim(),
    );

    expect(findingsAt(repoRoot, "CS001")).toHaveLength(3);
  });

  it("keeps a reference that resolves, however the writer spelled the root", () => {
    const repoRoot = createRepo();
    writeRepoFile(repoRoot, "src/registry/yaml.ts", "export const YAML = 1;");
    writeRepoFile(repoRoot, "src/render/node-labels.ts", "export const LABELS = 1;");
    writeRepoFile(repoRoot, "docs/roadmaps/01-the-thing-runs.md", "# One");
    writeRepoFile(
      repoRoot,
      "src/design/notes.ts",
      `
/**
 * Context-relative \`registry/yaml.ts\`, extensionless \`render/node-labels\`,
 * repo-rooted \`docs/roadmaps/01-the-thing-runs.md\`, a bare \`yaml.ts\`, and the alias
 * \`@/render/node-labels\`.
 */
export const NOTE = 1;
`.trim(),
    );

    expect(findingsAt(repoRoot, "CS013")).toEqual([]);
  });

  /**
   * `@/x` is this repo's own alias for `src/x`, so it is held to the same
   * standard as any other path — unlike `@scope/package`, which is not ours to
   * resolve. The slash right after the `@` is the whole difference.
   */
  it("flags an alias that resolves to nothing, and leaves a scoped package alone", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/notes.ts",
      `
/** Reaches \`@/store/interaction-store\`, unlike \`@vercel/functions\`. */
export const NOTE = 1;
`.trim(),
    );

    expect(findingsAt(repoRoot, "CS013")).toHaveLength(1);
  });

  it("flags the path that resembles those and is not there", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/notes.ts",
      `
/** Extracted from \`design/gone.ts\`, which nobody can grep for. */
export const NOTE = 1;
`.trim(),
    );

    expect(findingsAt(repoRoot, "CS013")).toHaveLength(1);
  });

  it("flags a bare filename nothing in the repo carries", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/notes.ts",
      `
/** The same posture \`interaction-store.ts\` took before it was renamed. */
export const NOTE = 1;
`.trim(),
    );

    expect(findingsAt(repoRoot, "CS013")).toHaveLength(1);
  });
});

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

    expect(findingsAt(repoRoot, "CS005")).toEqual([]);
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

    expect(findingsAt(repoRoot, "CS005")).toEqual([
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

    expect(findingsAt(repoRoot, "CS009")).toEqual([]);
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

    expect(findingsAt(repoRoot, "CS009")).toEqual([expect.objectContaining({ ruleId: "CS009" })]);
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

    expect(findingsAt(repoRoot, "ZD001")).toEqual([]);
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

    expect(findingsAt(repoRoot, "ZD001")).toEqual([expect.objectContaining({ ruleId: "ZD001" })]);
  });
});

describe("ST001 — store subscriptions", () => {
  it("leaves the handle accessor alone, which does not subscribe at all", () => {
    // The gap this rule shipped with: it was written against a guessed API and
    // flagged every argument-less `useDesignStore()`. That name belongs to the
    // non-subscribing handle, so the rule fired on the pattern it wants.
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/save.tsx",
      `
"use client";

export function Save() {
  const store = useDesignStore();
  const handleClick = () => persist(store.getState().design);
  return <button onClick={handleClick}>Save</button>;
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "ST001")).toEqual([]);
  });

  it("leaves a narrow selector alone", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/count.tsx",
      `
"use client";

export function Count() {
  const total = useDesign((state) => state.design.nodes.length);
  return <span>{total}</span>;
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "ST001")).toEqual([]);
  });

  it("still flags a subscription to the whole document", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/whole.tsx",
      `
"use client";

export function Whole() {
  const design = useDesign((state) => state.design);
  return <span>{design.title}</span>;
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "ST001")).toEqual([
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
  const state = useStore(designStore);
  return <span>{state.design.title}</span>;
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "ST001")).toEqual([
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

    expect(findingsAt(repoRoot, "ST003")).toEqual([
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

    expect(findingsAt(repoRoot, "ST003")).toEqual([]);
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

    expect(findingsAt(repoRoot, "ST003")).toEqual([expect.objectContaining({ ruleId: "ST003" })]);
  });
});

describe("PU001 — engine purity", () => {
  it("leaves crypto.subtle alone, which is deterministic hashing rather than an RNG", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/simulation/hash.ts",
      `
export async function hashOf(bytes: Uint8Array): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", bytes);
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "PU001")).toEqual([]);
  });

  it("leaves a comment that mentions the forbidden calls in prose", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/simulation/notes.ts",
      `
// No crypto.randomUUID(), no Date.now(), no Math.random() anywhere here.
export const PURE = true;
`.trim(),
    );

    expect(findingsAt(repoRoot, "PU001")).toEqual([]);
  });

  it("leaves crypto.randomUUID() alone outside the engine, where purity is not the rule", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/ids.ts",
      `
export function newId(): string {
  return crypto.randomUUID();
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "PU001")).toEqual([]);
  });

  it("still flags crypto.randomUUID() inside the engine", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/simulation/new-thing.ts",
      `
export function createThing(): { id: string } {
  return { id: crypto.randomUUID() };
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "PU001")).toEqual([expect.objectContaining({ ruleId: "PU001" })]);
  });

  it("still flags Date.now() and Math.random() inside the engine", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/simulation/clock.ts",
      `
export function stamp(): number {
  return Date.now();
}

export function jitter(): number {
  return Math.random();
}
`.trim(),
    );

    const findings = findingsAt(repoRoot, "PU001");
    expect(findings).toHaveLength(2);
  });
  it("leaves the CLI alone, which is the one place in the package that touches a disk", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/cli/clock.ts",
      `
export function stamp(): number {
  return Date.now();
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "PU001")).toEqual([]);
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
  const waitsOnlyOnIdle = share < 1;
  return scalesWithTraffic && waitsOnlyOnIdle ? share : 0;
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "PR003")).toEqual([]);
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

    expect(findingsAt(repoRoot, "PR003")).toEqual([expect.objectContaining({ ruleId: "PR003" })]);
  });

  /**
   * The regression from generalising the verb list to "a word ending in `s`,
   * then a capital". English marks a plural noun and a third-person verb the
   * same way, so `nodePorts` matched, `isBooleanCallName` called it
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
  const keys = nodePorts(nodeId);
  return keys ?? [];
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "PR003")).toEqual([]);
  });
});

describe("CS014 — names that finish themselves", () => {
  it("keeps a preposition that LEADS, which is the conversion idiom", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/format.ts",
      `
export function toDesignDocument(design: string): string {
  return design;
}
export function fromDesignDocument(document: string): string {
  return document;
}
`,
    );

    expect(findingsAt(repoRoot, "CS014")).toEqual([]);
  });

  it("keeps the timestamp convention and the words that name endpoints", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/record.ts",
      `
export interface Row {
  updatedAt: string;
  resetAt: string;
  from: string;
  to: string;
  at: string;
}
export function depthAt(point: number): number {
  return point;
}
`,
    );

    // `At` left the list after one run flagged fifteen of these. `from`/`to`
    // name an edge's endpoints and an email's recipient.
    expect(findingsAt(repoRoot, "CS014")).toEqual([]);
  });

  it("keeps a data field, and still catches a field holding a function", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/provenance.ts",
      `
export interface Parsed {
  migratedFrom: number | undefined;
}
export interface Figure {
  of: (state: string) => string;
}
`,
    );

    // A data field shows its type where it is declared, so there is no
    // signature to open — "migrated from version one" is a provenance phrase.
    // A field whose type is a function is a call in a field's clothing.
    const flagged = findingsAt(repoRoot, "CS014").map((each) => each.context?.name);
    expect(flagged).not.toContain("migratedFrom");
    expect(flagged).toContain("of");
  });

  it("keeps the blessed abbreviations, and words that merely contain a banned one", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/shapes.ts",
      `
export interface PanelProps {
  hostRef: string;
}
export interface CliConfig {
  root: string;
}
export function repositories(): string[] {
  return [];
}
export function formatPct(share: number): string {
  return String(share);
}
`,
    );

    // `Props`, `Ref`, `Config` and `Pct` are settled as universal. `repositories`
    // contains no `Repo` segment — the boundary is what stops that firing.
    expect(findingsAt(repoRoot, "CS014")).toEqual([]);
  });

  it("still catches the constructs those resemble", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/bad.ts",
      `
// Deliberately bad names. A repo-wide rename swept this fixture once, which
// is its own small lesson: the file that proves a rule catches something has
// to contain the thing being caught.
export interface Holder {
  of: (state: string) => string;
}
export interface RepoSummary {
  name: string;
}
export function materialiseDesign(): void {}
`,
    );

    const ids = findingsAt(repoRoot, "CS014").map((each) => each.context?.name);
    expect(ids).toEqual(expect.arrayContaining(["of", "RepoSummary", "materialiseDesign"]));
  });

  it("leaves a trailing preposition to CS018 and to review", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/design/capacity.ts",
      `
export function capacityFrom(spec: string): string {
  return spec;
}
export function getCapacityFrom(spec: string): string {
  return spec;
}
`,
    );

    expect(findingsAt(repoRoot, "CS014")).toEqual([]);
    expect(findingsAt(repoRoot, "CS018").map((each) => each.legacyKey)).toEqual(["capacityFrom"]);
  });
});

describe("BD003 — allow-listed paths that exist", () => {
  it("stays quiet on a repository that does not carry the tree at all", () => {
    /*
     * The rule reads a hardcoded list of this repo's own paths, and every
     * fixture here is a fresh temp directory that has none of them. Reporting
     * eight missing files against a repository the list was never about is
     * exactly the crying-wolf failure the rule exists to catch, committed by
     * the rule itself — so an absent TREE means "not this repository" rather
     * than "these files were deleted".
     */
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/app/page.tsx",
      "export default function Page() {\n  return null;\n}\n",
    );

    expect(findingsAt(repoRoot, "BD003")).toEqual([]);
  });

  it("flags an entry whose tree is present and whose file is gone", () => {
    // The case it is for: `src/git-provider/storage/` exists, so this IS the
    // repository the list describes, and a listed file that is not there is a
    // check pointed at nothing.
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/git-provider/storage/credential-exchange.ts",
      'import "server-only";\n\nexport const credentialExchange = null;\n',
    );

    const missing = findingsAt(repoRoot, "BD003").map((each) => each.message);

    expect(missing.length).toBeGreaterThan(0);
    expect(missing.some((message) => message.includes("credential-exchange.ts"))).toBe(false);
  });
});

describe("CS015 — transposable parameter lists", () => {
  it("keeps a long list whose parameters the compiler can already tell apart", () => {
    /*
     * The shape that killed the first draft of this rule. Length alone flags
     * `renderEdges`, whose eleven parameters are eleven distinct object types:
     * every transposition is a type error, so nothing here needs a name the
     * compiler is not already supplying.
     */
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/render/edge-layer.ts",
      [
        "export function renderEdges(",
        "  stage: Stage,",
        "  design: Design,",
        "  solution: SolveResult,",
        "  camera: Camera,",
        "  projector: Projector,",
        "  theme: Theme,",
        "): void {",
        "  return;",
        "}",
      ].join("\n"),
    );

    expect(findingsAt(repoRoot, "CS015")).toEqual([]);
  });

  it("keeps three of a type, where the order is the convention", () => {
    // `clamp`, `lerp` and thirteen `edge(id, from, to)` test helpers all sit
    // here. Measured across this repo, three flags 55 functions and most are
    // correct code — which is why the budget is three rather than two.
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/board/camera.ts",
      [
        "export const clamp = (value: number, min: number, max: number): number =>",
        "  Math.min(Math.max(value, min), max);",
        "",
        "export const edge = (id: string, from: string, to: string) => ({ id, from, to });",
      ].join("\n"),
    );

    expect(findingsAt(repoRoot, "CS015")).toEqual([]);
  });

  it("keeps a list already split into a subject and a named object", () => {
    // The fixed version must not trip the rule as loudly as the broken one,
    // which is the tell every proxy in this checker failed.
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/workspace/storage/refs.ts",
      [
        "export const revertCommit = async (",
        "  workspaceId: string,",
        "  id: RepositoryId,",
        "  reversal: { oid: string; path: string; message: string },",
        "): Promise<void> => {",
        "  return;",
        "};",
      ].join("\n"),
    );

    expect(findingsAt(repoRoot, "CS015")).toEqual([]);
  });

  it("flags four of one type, and names them", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/workspace/storage/last-branch.ts",
      [
        "export const writeRememberedBranch = (",
        "  workspaceId: string,",
        "  repositoryId: string,",
        "  designPath: string,",
        "  branch: string,",
        "): void => {",
        "  return;",
        "};",
      ].join("\n"),
    );

    const [only, ...rest] = findingsAt(repoRoot, "CS015");

    expect(rest).toEqual([]);
    expect(only?.context).toMatchObject({
      functionName: "writeRememberedBranch",
      primitive: "string",
      transposable: ["workspaceId", "repositoryId", "designPath", "branch"],
    });
  });

  it("counts an optional primitive, which is as transposable as a required one", () => {
    // `timeoutMs: number | undefined` beside three other numbers is four a
    // caller can reorder — the optionality changes nothing about the hazard.
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/simulation/solver/retry-wait.ts",
      [
        "export const retriedWaitMs = (",
        "  target: LatencyPair,",
        "  timeoutMs: number | undefined,",
        "  failureRate: number,",
        "  attempts: number,",
        "  quantile: number,",
        "): number => 0;",
      ].join("\n"),
    );

    expect(findingsAt(repoRoot, "CS015")).toHaveLength(1);
  });

  it("does not count a union of two real types, which cannot be swapped silently", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/shared/lib/format.ts",
      [
        "export const describe = (",
        "  first: string,",
        "  second: string,",
        "  third: string,",
        "  fourth: string | number,",
        "): string => `${first}${second}${third}${String(fourth)}`;",
      ].join("\n"),
    );

    expect(findingsAt(repoRoot, "CS015")).toEqual([]);
  });
});

describe("PR004 — named conditions, in each file", () => {
  it("finds a condition of three terms in an if, a while, a ternary and a returned ternary", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/board/picking.ts",
      [
        "export function getPick(a: boolean, b: boolean, c: boolean): number {",
        "  if (a && b && c) return 1;",
        "  while (a || (b && c)) return 2;",
        "  const pick = a && !b && c ? 3 : 4;",
        "  return a || b || c ? pick : 0;",
        "}",
      ].join("\n"),
    );

    const findings = findingsAt(repoRoot, "PR004");

    expect(findings.map((finding) => finding.line)).toEqual([2, 3, 4, 5]);
    expect(new Set(findings.map((finding) => finding.legacyKey))).toEqual(new Set(["getPick"]));
  });

  it("keeps two terms, and a returned boolean, which its function's name names", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/board/picking.ts",
      [
        "export function isPickable(a: boolean, b: boolean, c: boolean): boolean {",
        "  if (a && b) return true;",
        "  return a && b && c;",
        "}",
        "export const isOpen = (a: boolean, b: boolean, c: boolean): boolean => a || b || c;",
      ].join("\n"),
    );

    expect(findingsAt(repoRoot, "PR004")).toEqual([]);
  });
});

describe("CS019 — a boolean that switches a formula", () => {
  it("finds a flag that chooses between two formulas, in a ternary or an if that returns", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/simulation/solver/node.ts",
      [
        "export const nodeLatencyMs = (serviceMs: number, drainMs: number, isFull: boolean): number =>",
        "  isFull && Number.isFinite(drainMs) ? serviceMs + drainMs : serviceMs * 2;",
        "export function variability(isMeasured = false): number {",
        "  if (isMeasured) return 1;",
        "  return 2;",
        "}",
      ].join("\n"),
    );

    const keys = findingsAt(repoRoot, "CS019").map((finding) => finding.legacyKey);

    expect(keys).toEqual(["nodeLatencyMs(isFull)", "variability(isMeasured)"]);
  });

  it("keeps a guard, a flag passed on, and a boolean that is data on a record", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/simulation/solver/node.ts",
      [
        "export function save(isDryRun: boolean): void {",
        "  if (isDryRun) return;",
        "  console.info('saved');",
        "}",
        "export const outer = (isFull: boolean): number => inner(isFull);",
        "export const inner = (isFull: boolean): number => Number(isFull);",
        "export const latency = (terms: { isFull: boolean }): number => (terms.isFull ? 1 : 2);",
      ].join("\n"),
    );

    expect(findingsAt(repoRoot, "CS019")).toEqual([]);
  });
});

describe("CS018 — a verb starts each function", () => {
  it("finds a noun, a preposition, and a third-person start that returns no boolean", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/board/geometry.ts",
      [
        "export const nodeBounds = (width: number): number => width * 2;",
        "export function byLayer(layers: number[]): number[] { return layers; }",
        "export const movesTo = (count: number): number[] => [count];",
        "interface Port { threadsAt: (id: string) => number; nearestPort(): string }",
        "class Card { cardWidth(): number { return 1; } }",
      ].join("\n"),
    );

    const keys = findingsAt(repoRoot, "CS018").map((finding) => finding.legacyKey);

    expect(new Set(keys)).toEqual(
      new Set(["nodeBounds", "byLayer", "movesTo", "threadsAt", "nearestPort", "cardWidth"]),
    );
    expect(keys).toHaveLength(6);
  });

  it("finds compute, and says which verb takes its place", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/board/geometry.ts",
      "export const computeNodeBounds = (width: number): number => width * 2;",
    );

    const findings = findingsAt(repoRoot, "CS018");

    expect(findings.map((finding) => finding.legacyKey)).toEqual(["computeNodeBounds"]);
    expect(findings[0]?.message).toContain("use `get`");
  });

  it("takes arrange as a leading verb", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/board/arrange.ts",
      "export const arrangeByFlow = (count: number): number[] => [count];",
    );

    expect(findingsAt(repoRoot, "CS018")).toEqual([]);
  });

  it("keeps a library's verb only under its folder, and a framework's name only as spelled", () => {
    const repoRoot = createRepo();
    writeRepoFile(repoRoot, "src/board/label.ts", "export const destroyLabel = (): void => {};");
    writeRepoFile(
      repoRoot,
      "src/components/branches.ts",
      "export const deleteBranch = async (name: string): Promise<string> => name;",
    );
    writeRepoFile(
      repoRoot,
      "src/app/page.tsx",
      "export async function generateTitle(): Promise<string> { return ''; }",
    );
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/cli/report.ts",
      "export const plain = (text: string): string => text;",
    );

    const keys = findingsAt(repoRoot, "CS018").map((finding) => finding.legacyKey);

    expect(new Set(keys)).toEqual(
      new Set(["destroyLabel", "deleteBranch", "generateTitle", "plain"]),
    );
  });

  it("keeps verbs, maths names, standard algorithm names, with, a boolean in the third person, components and props", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/board/geometry.ts",
      [
        "export const getNodeBounds = (width: number): number => width * 2;",
        "export const placeItems = (count: number): number[] => [count];",
        "export const scaleRates = (rates: number[], factor: number): number[] => rates.map((rate) => rate * factor);",
        "export const log1p = (value: number): number => Math.log1p(value);",
        "export const twoSum = (left: number, right: number): number => left + right;",
        "export const easeOutCubic = (progress: number): number => progress;",
        "export const withRoute = (route: string): string => route;",
        "export const matchesNode = (id: string, other: string) => id === other;",
        "export function containsPoint(points: string[], point: string): boolean {",
        "  return points.includes(point);",
        "}",
        "export const needsRefresh = (age: number): age is 0 => age === 0;",
        "export function Panel(): null { return null; }",
        "interface PanelProps { onSelect: () => void }",
        "const handlers = { nodeBounds: () => 1 };",
      ].join("\n"),
    );
    writeRepoFile(
      repoRoot,
      "src/workspace/storage/filesystem.ts",
      "export const mkdir = async (path: string): Promise<string> => path;",
    );
    writeRepoFile(repoRoot, "src/render/label.ts", "export const destroyLabel = (): void => {};");
    writeRepoFile(
      repoRoot,
      "src/workspace/storage/refs.ts",
      "export const deleteBranch = async (name: string): Promise<string> => name;",
    );
    writeRepoFile(
      repoRoot,
      "src/app/page.tsx",
      "export async function generateMetadata(): Promise<object> { return {}; }",
    );
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/cli/terminal.ts",
      "export const plain = (text: string): string => text;",
    );
    writeRepoFile(
      repoRoot,
      "src/board/geometry.test.ts",
      "const nodeBounds = (width: number): number => width;",
    );

    expect(findingsAt(repoRoot, "CS018")).toEqual([]);
  });
});

describe("PR006 — a call in a JSX prop", () => {
  it("leaves a named value, cn() in className, and a handler that calls something", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/link-row.tsx",
      `
export function LinkRow({ repository, isActive, onOpen }: LinkRowProps) {
  const href = buildRepositoryUrl(repository);
  return (
    <a
      href={href}
      className={cn("underline", isActive && "font-medium")}
      onClick={() => onOpen(repository)}
    />
  );
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "PR006")).toEqual([]);
  });

  it("finds a call, and an awaited call, in a prop", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/link-row.tsx",
      `
export async function LinkRow({ repository, designId }: LinkRowProps) {
  return <Workspace href={buildRepositoryUrl(repository)} design={await openDesign(designId)} />;
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "PR006").map((finding) => finding.line)).toEqual([2, 2]);
  });
});

describe("CS020 — a function that only wraps a lookup", () => {
  it("leaves a lookup at its use, and a function that does more than look up", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/shared/lib/tone.ts",
      `
export const TEXT_TONE = { warning: "text-warning" } as const;
export const toneClass = TEXT_TONE["warning"];
export const getToneOrQuiet = (tone: Tone) => TEXT_TONE[tone] ?? "text-muted";
export const getFirstTone = (tones: Tone[]) => TEXT_TONE[tones[0]];
export const pickTone = (tone: Tone) => toneByKey[tone];
`.trim(),
    );

    expect(findingsAt(repoRoot, "CS020")).toEqual([]);
  });

  it("finds an arrow and a declaration that only index a constant map", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/shared/lib/tone.ts",
      `
export const getToneClass = (tone: Tone) => TEXT_TONE[tone];
export function getLevelColour(level: Level) {
  return LEVEL_COLOUR[level];
}
`.trim(),
    );

    expect(findingsAt(repoRoot, "CS020").map((finding) => finding.line)).toEqual([1, 2]);
  });
});

describe("BD005 — the plain solve outside the ladder", () => {
  it("leaves the storm solve, the ladder, the solver itself and a test", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/canvas/preview.ts",
      'import { solveWithRetryStorm } from "kzkt/simulation/solver";',
    );
    writeRepoFile(
      repoRoot,
      "src/components/canvas/solve-protocol.ts",
      'import { solve, solveWithRetryStorm } from "kzkt/simulation/solver";',
    );
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/simulation/solver/retry-storm.ts",
      'import { solve } from "./solve";',
    );
    writeRepoFile(
      repoRoot,
      "src/components/canvas/preview.test.ts",
      'import { solve } from "kzkt/simulation/solver";',
    );

    expect(findingsAt(repoRoot, "BD005")).toEqual([]);
  });

  it("finds the plain solve imported by name or under another name", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/canvas/preview.ts",
      'import { solve } from "kzkt/simulation/solver";',
    );
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/scenario/verdict.ts",
      'import { solve as solveDesign } from "../simulation/solver";',
    );

    expect(findingsAt(repoRoot, "BD005").map((finding) => finding.path)).toEqual([
      "packages/kzkt/src/scenario/verdict.ts",
      "src/components/canvas/preview.ts",
    ]);
  });
});

describe("BD004 — process.env outside the env module", () => {
  it("leaves the env module, a destructured env, a comment, and the engine's CLI", () => {
    const repoRoot = createRepo();
    writeRepoFile(repoRoot, "src/shared/infra/env.ts", "export const env = parse(process.env);");
    writeRepoFile(
      repoRoot,
      "src/git-provider/config.ts",
      `
// A rule that reads process.env at the point of use is the thing this avoids.
const { AUTH_SECRET } = env;
`.trim(),
    );
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/cli/entry.ts",
      "const noColour = process.env.NO_COLOR;",
    );

    expect(findingsAt(repoRoot, "BD004")).toEqual([]);
  });

  it("finds a read of process.env in another app module", () => {
    const repoRoot = createRepo();
    writeRepoFile(repoRoot, "src/shared/infra/env.ts", "export const env = parse(process.env);");
    writeRepoFile(
      repoRoot,
      "src/components/canvas/flag.ts",
      "export const isDev = process.env.NODE_ENV;",
    );

    expect(findingsAt(repoRoot, "BD004").map((finding) => finding.path)).toEqual([
      "src/components/canvas/flag.ts",
    ]);
  });
});
