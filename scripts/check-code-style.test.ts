import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  type Finding,
  formatText,
  hasFailingFindings,
  pruneLegacyList,
  runChecks,
  summarize,
} from "./check-code-style";

function createBareRepo(): string {
  return mkdtempSync(path.join(tmpdir(), "kzkt-code-style-"));
}

function writeRepoFile(repoRoot: string, filePath: string, content: string): void {
  const absolutePath = path.join(repoRoot, filePath);
  mkdirSync(path.dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content, "utf-8");
}

/** A repository whose glossary CS016 can read, for a fixture about any other rule. */
function createRepo(): string {
  const repoRoot = createBareRepo();
  writeRepoFile(
    repoRoot,
    "docs/reference/strategic-ddd.md",
    "| Context | Home |\n| ------- | ---- |\n| Fixture | `fixture` |\n",
  );
  writeRepoFile(
    repoRoot,
    "docs/reference/GLOSSARY.md",
    "## Fixture\n\n| Today | Becomes |\n| ----- | ------- |\n| `old` | `new` |\n",
  );
  return repoRoot;
}

/** Findings for one rule. Other CS rules firing on a fixture is noise here. */
function csFindings(repoRoot: string, ruleId: string) {
  return runChecks({ repoRoot, families: new Set(["CS"]) }).filter(
    (finding) => finding.ruleId === ruleId,
  );
}

describe("check-code-style", () => {
  it("reports an arbitrary text size in the frame as CS021", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/example.tsx",
      `
// A comment that names text-[13px] is not a class.
export function Example() {
  return <p className="text-[13px] text-[var(--size)] text-[#fff]">Words</p>;
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["CS"]) }).filter(
      (finding) => finding.ruleId === "CS021",
    );

    expect(findings).toEqual([
      expect.objectContaining({ ruleId: "CS021", path: "src/components/example.tsx", line: 3 }),
    ]);
  });

  it("reports exported arrow components as RC001", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/example.tsx",
      `
export const ExampleCard = () => {
  return <div />;
};
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["RC"]) });

    expect(findings).toEqual([
      expect.objectContaining({
        ruleId: "RC001",
        severity: "error",
        path: "src/components/example.tsx",
        line: 1,
      }),
    ]);
  });

  it("reports React namespace access as RC009", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/example.tsx",
      `
import * as React from "react";

export function Example({ children }: { children: React.ReactNode }) {
  const value = React.useMemo(() => children, [children]);
  return <>{value}</>;
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["RC"]) });

    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ruleId: "RC009",
          severity: "error",
          path: "src/components/example.tsx",
        }),
      ]),
    );
  });

  it("reports a server component importing the renderer as BD001", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/app/page.tsx",
      `
import { createBoardView } from "@/render/board-view";

export default function Page() {
  return <div onClick={() => createBoardView} />;
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["BD"]) });

    expect(findings).toEqual([
      expect.objectContaining({ ruleId: "BD001", severity: "error", path: "src/app/page.tsx" }),
    ]);
  });

  it("allows a client component to import the renderer", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/app/board-host.tsx",
      `
"use client";

import { createBoardView } from "@/render/board-view";

export function BoardHost() {
  return <div onClick={() => createBoardView} />;
}
`.trim(),
    );

    expect(runChecks({ repoRoot, families: new Set(["BD"]) })).toEqual([]);
  });

  it("does not demand React Hook Form for a fieldless Server Action form", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/auth/sign-out.tsx",
      `
export function SignOut() {
  return (
    <form action={signOutOfAccount}>
      <button type="submit">Sign out</button>
    </form>
  );
}
`.trim(),
    );

    expect(runChecks({ repoRoot, families: new Set(["RC"]) })).toEqual([]);
  });

  it("leaves a single-field Server Action form alone", () => {
    // code-style.md exempts "simple local controls" and scopes React Hook Form
    // to "multi-field input". A one-input rename is the former, and it works
    // with JavaScript disabled.
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/rename.tsx",
      `
export function Rename() {
  return (
    <form action={renameDesign}>
      <input name="title" />
      <button type="submit">Rename</button>
    </form>
  );
}
`.trim(),
    );

    expect(runChecks({ repoRoot, families: new Set(["RC"]) })).toEqual([]);
  });

  it("demands React Hook Form once a form is multi-field", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/profile.tsx",
      `
export function Profile() {
  return (
    <form action={saveProfile}>
      <input name="name" />
      <input name="email" />
      <button type="submit">Save</button>
    </form>
  );
}
`.trim(),
    );

    expect(runChecks({ repoRoot, families: new Set(["RC"]) })).toEqual([
      expect.objectContaining({ ruleId: "RC004", severity: "error" }),
    ]);
  });

  it("flags the message of a thrown error on a screen, and nowhere else", () => {
    const repoRoot = createRepo();
    const code = `
export const toText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
`.trim();
    writeRepoFile(repoRoot, "src/components/panel-text.ts", code);
    writeRepoFile(repoRoot, "src/shared/errors/panel-text.ts", code);

    expect(csFindings(repoRoot, "CS022")).toEqual([
      expect.objectContaining({ path: "src/components/panel-text.ts", severity: "error" }),
    ]);
  });

  it("allows a message that is our own, and an error made of a thrown value", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/own-text.ts",
      `
export const toText = (finding: Finding): string => finding.message;
export const toThrown = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));
`.trim(),
    );

    expect(csFindings(repoRoot, "CS022")).toEqual([]);
  });

  it("allows an ok() constructor over the canonical Result shape", () => {
    // The false positive this rule used to produce: the only way to satisfy it
    // was to rename a function that returns exactly the right shape.
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/result.ts",
      `
export type Result<T> =
  | { success: true; data: T }
  | { success: false; message: string; statusCode: number };

export function ok<T>(data: T): Result<T> {
  return { success: true, data };
}
`.trim(),
    );

    expect(csFindings(repoRoot, "CS004")).toEqual([]);
  });

  it("flags an ok() constructor when the canonical shape is nowhere in sight", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/other-result.ts",
      `
export function ok<T>(data: T) {
  return { value: data };
}
`.trim(),
    );

    expect(csFindings(repoRoot, "CS004")).toEqual([
      expect.objectContaining({ ruleId: "CS004", severity: "error" }),
    ]);
  });

  it("always flags the competing ok:true shape, even beside the canonical one", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/mixed-result.ts",
      `
export function succeed<T>(data: T) {
  return { success: true, data };
}

export function legacy<T>(data: T) {
  return { ok: true, data };
}
`.trim(),
    );

    expect(csFindings(repoRoot, "CS004")).toEqual([
      expect.objectContaining({ ruleId: "CS004", severity: "error" }),
    ]);
  });

  it("does not read prose in comments as code", () => {
    // The regression that motivated splitting `lineFindings` from
    // `anyLineFindings`: a doc comment explaining a rule read as a violation
    // of it, and the only way to satisfy the checker was to write worse prose.
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/engine/note.ts",
      `
/**
 * Diff is meaningful: any difference in output is attributable to input.
 * Casting through as unknown as a shortcut is likewise only discussed here.
 */
export const NOTE = 1;
`.trim(),
    );

    expect(runChecks({ repoRoot, families: new Set(["CS"]) })).toEqual([]);
  });

  it("still reads comments for the rules whose subject is the comment", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/engine/disabled.ts",
      `
// eslint-disable-next-line no-console
export const VALUE = 1;
`.trim(),
    );

    expect(runChecks({ repoRoot, families: new Set(["CS"]) })).toEqual([
      expect.objectContaining({ ruleId: "CS003", severity: "error" }),
    ]);
  });

  it("reports semantic frontend ergonomics rules", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/example.tsx",
      `
export function Example({ a, b, c, count }: ExampleProps) {
  const valid = count > 0;
  return <>{a && b && c && <span>{valid}</span>}</>;
}

interface ExampleProps {
  a: boolean;
  b: boolean;
  c: boolean;
  count: number;
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["PR"]) });

    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: "PR003" }),
        expect.objectContaining({ ruleId: "PR004" }),
      ]),
    );
  });

  it("reports component order, inline callback, and hook return rules", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/example.tsx",
      `
function LocalBadge() {
  return <span />;
}

export function Example() {
  return (
    <button
      onClick={(event) => {
        event.preventDefault();
        LocalBadge();
      }}
    >
      Save
    </button>
  );
}

interface ExampleProps {
  label: string;
}

function useToggleThing() {
  return [true] as const;
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["RC", "PR", "ST"]) });

    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: "RC008" }),
        expect.objectContaining({ ruleId: "PR005" }),
        expect.objectContaining({ ruleId: "ST004" }),
      ]),
    );
  });

  it("reports exported helper API shape rules", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/helper.ts",
      `
export function readThing({ id }: { id: string }) {
  return id;
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["CS"]) });

    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: "CS006" }),
        expect.objectContaining({ ruleId: "CS007" }),
      ]),
    );
  });

  /**
   * The two size rules answer differently on purpose (2026-08-14). A file over
   * budget fails; a long function is only reported, because `code-style.md`
   * already says seams are chosen by responsibility rather than by line count,
   * and a rule that refuses a commit at a fixed length overrules that principle
   * every time the two disagree. Pinned here so flipping it back is a visible
   * decision rather than a one-word edit.
   */
  it("reports size budgets", () => {
    const repoRoot = createRepo();
    const longFunction = [
      "export function oversized() {",
      ...Array.from({ length: 1001 }, (_, index) => `  const value${index} = ${index};`),
      "  return 1;",
      "}",
    ].join("\n");

    writeRepoFile(repoRoot, "src/lib/oversized.ts", longFunction);

    const findings = runChecks({ repoRoot, families: new Set(["CS"]) });

    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: "CS011", severity: "error" }),
        expect.objectContaining({ ruleId: "CS012", severity: "info" }),
      ]),
    );
  });

  /** An advisory rule that still failed the build would be advisory in name only. */
  it("does not fail a build on function length alone", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/lib/long-but-fine.ts",
      [
        "export function getLongButFine(): number {",
        ...Array.from({ length: 500 }, (_, index) => `  const value${index} = ${index};`),
        "  return 1;",
        "}",
      ].join("\n"),
    );

    const findings = runChecks({ repoRoot, families: new Set(["CS"]) });

    expect(findings.filter((each) => each.ruleId === "CS012")).not.toEqual([]);
    expect(findings.filter((each) => each.severity === "error")).toEqual([]);
  });

  it("reports client files named actions and manual pending state", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/app/demo/actions.tsx",
      `
"use client";

export function DemoAction() {
  async function save() {
    setActing(true);
    await fetch("/api/demo");
    setActing(false);
  }
  return <button onClick={save}>Save</button>;
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["NX", "ST"]) });

    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: "NX003" }),
        expect.objectContaining({ ruleId: "ST003" }),
      ]),
    );
  });

  it("reports client mutation fetches that bypass Server Actions", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/app/demo/save-button.tsx",
      `
"use client";

export function SaveButton() {
  async function save() {
    await fetch("/api/demo", { method: "POST" });
  }

  return <button onClick={save}>Save</button>;
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["NX"]) });

    expect(findings).toEqual([
      expect.objectContaining({
        ruleId: "NX004",
        path: "src/app/demo/save-button.tsx",
      }),
    ]);
  });

  it("accepts React Hook Form calls with explicit schema input and output types", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/example-form.tsx",
      `
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";

const ExampleFormSchema = z.object({
  name: z.string(),
});

type ExampleFormInput = z.input<typeof ExampleFormSchema>;
type ExampleFormValues = z.output<typeof ExampleFormSchema>;

export function ExampleForm() {
  const form = useForm<ExampleFormInput, unknown, ExampleFormValues>({
    resolver: zodResolver(ExampleFormSchema),
  });

  return (
    <form onSubmit={form.handleSubmit(() => undefined)}>
      <input {...form.register("name")} />
    </form>
  );
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["RC"]) });
    const formFindings = findings.filter((finding) => ["RC004", "RC005"].includes(finding.ruleId));

    expect(formFindings).toEqual([]);
  });

  it("reports accessibility regressions", () => {
    const repoRoot = createRepo();
    writeRepoFile(
      repoRoot,
      "src/components/accessibility.tsx",
      `
export function AccessibilityExample({ onSelect }: AccessibilityExampleProps) {
  return (
    <>
      <div onClick={onSelect}>Open</div>
      <img src="/demo.png" />
      <Button size="icon" onClick={onSelect}>
        <Icon />
      </Button>
    </>
  );
}

interface AccessibilityExampleProps {
  onSelect: () => void;
}
`.trim(),
    );

    const findings = runChecks({ repoRoot, families: new Set(["AX"]) });

    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleId: "AX001" }),
        expect.objectContaining({ ruleId: "AX002" }),
        expect.objectContaining({ ruleId: "AX003" }),
      ]),
    );
  });

  it("summarizes findings by severity and rule", () => {
    const findings: Finding[] = [
      { ruleId: "RC001", severity: "error", path: "a.tsx", message: "a" },
      { ruleId: "RC001", severity: "error", path: "b.tsx", message: "b" },
      { ruleId: "ZD001", severity: "warn", path: "c.ts", message: "c" },
    ];

    expect(summarize(findings)).toEqual({
      total: 3,
      bySeverity: { error: 2, warn: 1, info: 0 },
      byRule: { RC001: 2, ZD001: 1 },
    });
  });

  it("formats an empty text report", () => {
    expect(formatText([])).toBe("No code-style findings.\n");
  });

  it("fails on errors and optionally warnings", () => {
    const warning: Finding = {
      ruleId: "ZD001",
      severity: "warn",
      path: "src/example.ts",
      message: "warn",
    };
    const error: Finding = {
      ruleId: "RC001",
      severity: "error",
      path: "src/example.tsx",
      message: "error",
    };

    expect(hasFailingFindings([warning], false)).toBe(false);
    expect(hasFailingFindings([warning], true)).toBe(true);
    expect(hasFailingFindings([error], false)).toBe(true);
  });
});

const LEGACY_LIST = "scripts/check-code-style.legacy.json";
const PANEL = "src/components/panel.tsx";

/** One PR004 break in each named function. */
function writePanel(repoRoot: string, functionNames: string[]): void {
  const functions = functionNames.map(
    (name) => `export function ${name}({ a, b, c }: { a: boolean; b: boolean; c: boolean }) {
  return <div>{a && b && c && <span />}</div>;
}`,
  );
  writeRepoFile(repoRoot, PANEL, functions.join("\n\n"));
}

function writeLegacyList(repoRoot: string, list: unknown): void {
  writeRepoFile(repoRoot, LEGACY_LIST, JSON.stringify(list));
}

const prFindings = (repoRoot: string) => runChecks({ repoRoot, families: new Set(["PR"]) });

describe("the legacy list", () => {
  it("reports a listed break as info", () => {
    const repoRoot = createRepo();
    writePanel(repoRoot, ["Panel"]);
    expect(prFindings(repoRoot)).toEqual([
      expect.objectContaining({ ruleId: "PR004", severity: "error" }),
    ]);

    writeLegacyList(repoRoot, { PR004: { [PANEL]: { Panel: 1 } } });

    expect(prFindings(repoRoot)).toEqual([
      expect.objectContaining({
        ruleId: "PR004",
        severity: "info",
        message: expect.stringContaining("[legacy list]"),
      }),
    ]);
  });

  it("fails a break past the listed count", () => {
    const repoRoot = createRepo();
    writePanel(repoRoot, ["Panel", "Panel"]);
    writeLegacyList(repoRoot, { PR004: { [PANEL]: { Panel: 1 } } });

    const severities = prFindings(repoRoot).map((item) => item.severity);

    expect(severities.sort()).toEqual(["error", "info"]);
  });

  it("fails an entry that no longer breaks its rule", () => {
    const repoRoot = createRepo();
    writePanel(repoRoot, []);
    writeLegacyList(repoRoot, { PR004: { [PANEL]: { Panel: 1 } } });

    expect(prFindings(repoRoot)).toEqual([
      expect.objectContaining({
        ruleId: "PR004",
        severity: "error",
        path: PANEL,
        message: expect.stringContaining("the list only gets shorter"),
      }),
    ]);
  });

  it("does not carry an entry across a rename of its function", () => {
    const repoRoot = createRepo();
    writePanel(repoRoot, ["Sidebar"]);
    writeLegacyList(repoRoot, { PR004: { [PANEL]: { Panel: 1 } } });

    const findings = prFindings(repoRoot);

    expect(findings).toHaveLength(2);
    expect(findings.every((item) => item.severity === "error")).toBe(true);
    expect(findings.map((item) => item.message).join("\n")).toContain("`Panel`");
  });

  it("lists a rule that names no subject by its file", () => {
    const repoRoot = createRepo();
    writeRepoFile(repoRoot, "src/components/card.tsx", "export const Card = () => <div />;");
    writeLegacyList(repoRoot, { RC001: { "src/components/card.tsx": { "": 1 } } });

    const findings = runChecks({ repoRoot, families: new Set(["RC"]) });

    expect(findings).toEqual([expect.objectContaining({ ruleId: "RC001", severity: "info" })]);
  });

  it("judges an entry stale only where its rule and its file ran", () => {
    const repoRoot = createRepo();
    writeRepoFile(repoRoot, "src/other.ts", "export const value = 1;");
    writeLegacyList(repoRoot, { PR004: { [PANEL]: { Panel: 1 } } });

    const otherFamily = runChecks({ repoRoot, families: new Set(["CS"]) });
    const otherPath = runChecks({ repoRoot, families: new Set(["PR"]), paths: ["src/other.ts"] });

    expect(otherFamily.filter((item) => item.ruleId === "PR004")).toEqual([]);
    expect(otherPath).toEqual([]);
  });

  it("prunes down to what the tree still finds, in key order, and adds nothing", () => {
    const repoRoot = createRepo();
    writePanel(repoRoot, ["Panel", "Header"]);
    writeLegacyList(repoRoot, {
      PR004: { [PANEL]: { Panel: 3, Header: 1, Gone: 2 }, "src/gone.tsx": { Old: 1 } },
    });

    const removedCount = pruneLegacyList(repoRoot);
    const written = readFileSync(path.join(repoRoot, LEGACY_LIST), "utf-8");

    expect(removedCount).toBe(5);
    expect(written).toBe(
      `${JSON.stringify({ PR004: { [PANEL]: { Header: 1, Panel: 1 } } }, null, 2)}\n`,
    );
  });
});

const CONTEXT_MAP = `| Context    | Home                   | Responsibility |
| ---------- | ---------------------- | -------------- |
| Simulation | \`packages/kzkt/src/sim\` | The solve      |
| Board      | \`src/board\`            | The canvas     |
`;

const SIMULATION_SECTION = `## Simulation

| Term  | In code         |
| ----- | --------------- |
| share | \`errorShare\`    |

| Today                              | Becomes                        | Step |
| ---------------------------------- | ------------------------------ | ---- |
| the key \`segments\`, and \`segment\` | \`requestClasses\`, \`requestClass\` | 6    |
| \`utilisation\`, on a node            | \`chargedUtilisationRatio\`     | 6    |
| \`downstreamMs\`, in the solver       | \`callWaitP99Ms\`               | 4    |
| \`rateState\`                         | a name that says what it holds | 5    |

| Today     | Becomes        | Where      |
| --------- | -------------- | ---------- |
| \`replicas\` | \`replicaCount\` | A node     |
`;

const SWAP_SECTION = `## Simulation

| Today               | Becomes             | Step |
| ------------------- | ------------------- | ---- |
| \`Repository\`       | \`LocalRepository\`  | 4    |
| \`RepositoryOrigin\` | \`Repository\`       | 4    |
| \`Cache\`            | \`Memo\`             | 4    |
`;

function writeGlossaryRepo(glossary: string, contextMap: string = CONTEXT_MAP): string {
  const repoRoot = createBareRepo();
  writeRepoFile(repoRoot, "docs/reference/strategic-ddd.md", contextMap);
  writeRepoFile(repoRoot, "docs/reference/GLOSSARY.md", `# Glossary\n\n${glossary}`);
  return repoRoot;
}

describe("CS016 — a retired word in a name", () => {
  it("finds a retired word in its context, and leaves the same word alone in another", () => {
    const repoRoot = writeGlossaryRepo(SIMULATION_SECTION);
    const source = "export const segmentKinds = 1;\nexport const errorShare = 2;\n";
    writeRepoFile(repoRoot, "packages/kzkt/src/sim/a.ts", source);
    writeRepoFile(repoRoot, "src/board/a.ts", source);

    const findings = csFindings(repoRoot, "CS016");

    expect(findings).toEqual([
      expect.objectContaining({
        path: "packages/kzkt/src/sim/a.ts",
        line: 1,
        legacyKey: "segmentKinds",
        message: expect.stringContaining("It becomes requestClasses, requestClass."),
      }),
    ]);
  });

  it("retires only the whole name where a row has a condition or a Where column", () => {
    const repoRoot = writeGlossaryRepo(SIMULATION_SECTION);
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/sim/a.ts",
      [
        "export const utilisation = 1;",
        "export const chargedUtilisationRatio = 2;",
        "export const downstreamMs = 3;",
        "export const upstreamDownstreamMsTotal = 4;",
        "export const replicas = 5;",
        "export const replicasRunning = 6;",
        "export const rateState = 7;",
      ].join("\n"),
    );

    const flagged = csFindings(repoRoot, "CS016").map((item) => item.legacyKey);

    expect(flagged).toEqual(["utilisation", "downstreamMs", "replicas"]);
  });

  it("leaves a name alone that another row of the section takes, as in a swap", () => {
    const repoRoot = writeGlossaryRepo(SWAP_SECTION);
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/sim/a.ts",
      [
        "export interface Repository {}",
        "export interface LocalRepository {}",
        "export const repositoryKey = 1;",
      ].join("\n"),
    );

    expect(csFindings(repoRoot, "CS016")).toEqual([]);
  });

  it("still finds a retired name that no other row of its section takes", () => {
    const takenElsewhere = `${SWAP_SECTION}\n## Board\n\n| Today | Becomes |\n| ----- | ------- |\n| \`Pick\` | \`Cache\` |\n`;
    const repoRoot = writeGlossaryRepo(takenElsewhere);
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/sim/a.ts",
      ["export interface RepositoryOrigin {}", "export const Cache = 1;"].join("\n"),
    );

    const flagged = csFindings(repoRoot, "CS016").map((item) => item.legacyKey);

    expect(flagged).toEqual(["RepositoryOrigin", "Cache"]);
  });

  it("reads each folder of a home cell that names two", () => {
    const twoHomes = CONTEXT_MAP.replace("`src/board`", "`src/board` and `src/frame`");
    const repoRoot = writeGlossaryRepo(
      `${SIMULATION_SECTION}\n${SIMULATION_SECTION.replace("## Simulation", "## Board")}`,
      twoHomes,
    );
    const source = "export const segmentKinds = 1;\n";
    writeRepoFile(repoRoot, "src/board/a.ts", source);
    writeRepoFile(repoRoot, "src/frame/a.ts", source);
    writeRepoFile(repoRoot, "src/other/a.ts", source);

    const flagged = csFindings(repoRoot, "CS016").map((item) => item.path);

    expect(flagged).toEqual(["src/board/a.ts", "src/frame/a.ts"]);
  });

  it("fails when the context map is missing", () => {
    const repoRoot = createBareRepo();
    writeRepoFile(repoRoot, "docs/reference/GLOSSARY.md", SIMULATION_SECTION);

    expect(csFindings(repoRoot, "CS016")).toEqual([
      expect.objectContaining({
        severity: "error",
        path: "docs/reference/strategic-ddd.md",
        message: expect.stringContaining("missing"),
      }),
    ]);
  });

  it("fails when the context table has no row, or a row with no home", () => {
    const emptyMap = "| Context | Home |\n| ------- | ---- |\n";
    const noHome = "| Context | Home |\n| ------- | ---- |\n| Simulation | the engine |\n";

    const emptyFindings = csFindings(writeGlossaryRepo(SIMULATION_SECTION, emptyMap), "CS016");
    const noHomeFindings = csFindings(writeGlossaryRepo(SIMULATION_SECTION, noHome), "CS016");

    expect(emptyFindings.map((item) => item.message).join()).toContain("has a row");
    expect(noHomeFindings.map((item) => item.message).join()).toContain("`Simulation`");
    expect([...emptyFindings, ...noHomeFindings].every((item) => item.severity === "error")).toBe(
      true,
    );
  });

  it("fails when the glossary is missing, or no section names a context", () => {
    const missing = createBareRepo();
    writeRepoFile(missing, "docs/reference/strategic-ddd.md", CONTEXT_MAP);
    const noSection = writeGlossaryRepo(SIMULATION_SECTION.replace("## Simulation", "## Engine"));

    expect(csFindings(missing, "CS016")).toEqual([
      expect.objectContaining({ path: "docs/reference/GLOSSARY.md", severity: "error" }),
    ]);
    expect(csFindings(noSection, "CS016")).toEqual([
      expect.objectContaining({
        path: "docs/reference/GLOSSARY.md",
        message: expect.stringContaining("No section heading names a context"),
      }),
    ]);
  });

  it("fails when a context's rename table is renamed or emptied", () => {
    const renamedColumn = SIMULATION_SECTION.replaceAll("| Today ", "| Was   ");
    const emptied = `## Simulation\n\n| Today | Becomes | Step |\n| ----- | ------- | ---- |\n`;
    expect(renamedColumn).not.toContain("| Today ");

    for (const glossary of [renamedColumn, emptied]) {
      expect(csFindings(writeGlossaryRepo(glossary), "CS016")).toEqual([
        expect.objectContaining({
          path: "docs/reference/GLOSSARY.md",
          message: expect.stringContaining("The Simulation section has no table"),
        }),
      ]);
    }
  });
});

describe("CS017 — an exported number with no unit or kind", () => {
  it("finds exported constants and the fields of exported types, and no parameter or local", () => {
    const repoRoot = writeGlossaryRepo(SIMULATION_SECTION);
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/sim/a.ts",
      [
        "export const RATE_AGREEMENT = 0.05;",
        "const LOCAL_TOLERANCE = 0.01;",
        "export interface NodeFigures {",
        "  utilisation: number;",
        "  loadPercent: number;",
        "  label: string;",
        "  latency?: { p50: number };",
        "}",
        "interface Hidden {",
        "  rate: number;",
        "}",
        "export type Bounds = { total: number; usedCount: number };",
        "export const scale = (factor: number): number => {",
        "  const half = factor / 2;",
        "  return half;",
        "};",
      ].join("\n"),
    );

    const flagged = csFindings(repoRoot, "CS017").map((item) => item.legacyKey);

    expect(new Set(flagged)).toEqual(
      new Set(["RATE_AGREEMENT", "utilisation", "loadPercent", "p50", "total"]),
    );
    expect(flagged).toHaveLength(5);
  });

  it("passes each unit and kind ending, a field inside a field with a unit, and a name the glossary writes", () => {
    const repoRoot = writeGlossaryRepo(SIMULATION_SECTION);
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/sim/a.ts",
      [
        "export interface Endings {",
        "  waitMs: number;",
        "  offeredRps: number;",
        "  payloadBytes: number;",
        "  costUnits: number;",
        "  errorShare: number;",
        "  stretchRatio: number;",
        "  sharePct: number;",
        "  threadCount: number;",
        "  layerIndex: number;",
        "  slotPosition: number;",
        "  callWaitMs?: { p50: number; p99: number };",
        "}",
      ].join("\n"),
    );

    expect(csFindings(repoRoot, "CS017")).toEqual([]);
  });

  it("exempts a field whose unit a sibling names, and EPSILON, but not a constant named value", () => {
    const repoRoot = writeGlossaryRepo(SIMULATION_SECTION);
    writeRepoFile(
      repoRoot,
      "packages/kzkt/src/sim/a.ts",
      [
        "export interface Term { label: string; value: number; unit?: string }",
        "export interface Derivation { equation: string; result: number }",
        "export interface BoundedValue { field: string; given: number; used: number | undefined }",
        "export const EPSILON = 1e-9;",
        "export const RELATIVE_EPSILON = 1e-4;",
        "export const value = 3;",
        "export interface Other { results: number }",
      ].join("\n"),
    );

    const flagged = csFindings(repoRoot, "CS017").map((item) => item.legacyKey);

    expect(new Set(flagged)).toEqual(new Set(["value", "results"]));
  });

  it("passes a name that ends in a word of a unit row, in that context only", () => {
    const boardSection = `## Board

| Term       | In code                   | Unit  |
| ---------- | ------------------------- | ----- |
| world unit | \`X\`, \`Width\`, \`Gap\` | world |

| Today     | Becomes   | Plan |
| --------- | --------- | ---- |
| \`oldName\` | \`newName\` | 8    |
`;
    const repoRoot = writeGlossaryRepo(`${SIMULATION_SECTION}\n${boardSection}`);
    const source =
      "export const ROW_GAP = 24;\nexport interface Rect { minX: number; width: number; depth: number }\n";
    writeRepoFile(repoRoot, "src/board/a.ts", source);
    writeRepoFile(repoRoot, "packages/kzkt/src/sim/a.ts", source);

    const flagged = csFindings(repoRoot, "CS017").map((item) => `${item.path}:${item.legacyKey}`);

    expect(new Set(flagged)).toEqual(
      new Set([
        "src/board/a.ts:depth",
        "packages/kzkt/src/sim/a.ts:ROW_GAP",
        "packages/kzkt/src/sim/a.ts:minX",
        "packages/kzkt/src/sim/a.ts:width",
        "packages/kzkt/src/sim/a.ts:depth",
      ]),
    );
  });

  it("passes a term that another section of the glossary writes", () => {
    const boardSection = `## Board

| Term | In code      |
| ---- | ------------ |
| zoom | \`zoomLevel\` |

| Today     | Becomes   | Plan |
| --------- | --------- | ---- |
| \`oldName\` | \`newName\` | 8    |
`;
    const repoRoot = writeGlossaryRepo(`${SIMULATION_SECTION}\n${boardSection}`);
    writeRepoFile(
      repoRoot,
      "src/board/a.ts",
      "export interface Shown { requestClass: number; zoomLevel: number; spread: number }\n",
    );

    const flagged = csFindings(repoRoot, "CS017").map((item) => item.legacyKey);

    expect(flagged).toEqual(["spread"]);
  });

  it("checks only a context that has a glossary section", () => {
    const repoRoot = writeGlossaryRepo(SIMULATION_SECTION);
    writeRepoFile(repoRoot, "src/board/a.ts", "export const RATE_AGREEMENT = 0.05;\n");

    expect(csFindings(repoRoot, "CS017")).toEqual([]);
  });
});
