import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  checkSte,
  isInDefaultScope,
  main,
  parseForbiddenSynonyms,
  plainEnglishFiles,
} from "./check-ste-terms";

const termsWithForbiddenTable = [
  "| Term | Meaning |",
  "| ---- | ------- |",
  "| bug  | A fault. |",
  "",
  "### Words to avoid in prose",
  "",
  "| Use          | Do not use         |",
  "| ------------ | ------------------ |",
  '| Git provider | forge, "git host"  |',
].join("\n");

const forbiddenSynonyms = parseForbiddenSynonyms(termsWithForbiddenTable);

const cleanDocument = [
  "# A clean document",
  "",
  "The Git provider hosts the repository. Use a cache, for example Redis.",
  "",
  "## A heading of seven words only here",
].join("\n");

function rulesFound(markdown: string): string[] {
  return checkSte(markdown, forbiddenSynonyms).map((finding) => finding.rule);
}

/** A test that plants a break must prove that the plant changed the text, or it passes for nothing. */
function plant(original: string, from: string, to: string): string {
  const planted = original.replace(from, to);
  expect(planted).not.toBe(original);
  return planted;
}

describe("the forbidden-synonyms table", () => {
  it("lists each word that the table forbids, with the word to use", () => {
    expect(forbiddenSynonyms).toEqual([
      { use: "Git provider", forbidden: "forge" },
      { use: "Git provider", forbidden: "git host" },
    ]);
  });

  it("reads the columns by name, and only the table under its own heading", () => {
    const otherTableFirst = [
      "### Words to avoid",
      "",
      "| Concept | Use | Do not use |",
      "| ------- | --- | ---------- |",
      "| A thing | `Design` | `Document` |",
      "",
      termsWithForbiddenTable,
    ].join("\n");

    expect(parseForbiddenSynonyms(otherTableFirst)).toEqual(forbiddenSynonyms);
  });

  it("takes each backticked phrase of a cell, and keeps a phrase of two words whole", () => {
    const withCodeSpans = termsWithForbiddenTable.replace(
      '| Git provider | forge, "git host"  |',
      "| Git provider | `forge` (retired), `git host` |",
    );
    expect(withCodeSpans).not.toBe(termsWithForbiddenTable);

    expect(parseForbiddenSynonyms(withCodeSpans)).toEqual(forbiddenSynonyms);
  });

  it("is empty when the terms file has no such table", () => {
    expect(
      parseForbiddenSynonyms("| Term | Meaning |\n| ---- | ------- |\n| bug | A fault. |"),
    ).toEqual([]);
  });
});

describe("the glossary of this repository", () => {
  const glossaryPairs = parseForbiddenSynonyms(readFileSync("docs/reference/GLOSSARY.md", "utf8"));

  it("holds the pairs that the product owner approved", () => {
    expect(glossaryPairs).toEqual([
      { use: "traffic factor", forbidden: "traffic multiplier" },
      { use: "spare capacity", forbidden: "throughput headroom" },
      { use: "capacity", forbidden: "throughput ceiling" },
      { use: "shed threshold", forbidden: "operating ceiling" },
      { use: "stretch factor", forbidden: "queueing factor" },
      { use: "issue", forbidden: "findings" },
      { use: "issue", forbidden: "a finding" },
      { use: "issue", forbidden: "the finding" },
    ]);
  });

  it("finds a planted phrase of the table in a sentence of prose", () => {
    const sentence = "The traffic factor scales each request class.";
    const planted = sentence.replace("traffic factor", "traffic multiplier");
    expect(planted).not.toBe(sentence);

    expect(checkSte(sentence, glossaryPairs)).toEqual([]);
    expect(checkSte(planted, glossaryPairs).map((finding) => finding.message)).toEqual([
      'Write "traffic factor", not "traffic multiplier".',
    ]);
  });
});

describe("checkSte", () => {
  it("finds nothing in a clean document", () => {
    expect(rulesFound(cleanDocument)).toEqual([]);
  });

  it("finds a planted forbidden synonym, with its line and the word to use", () => {
    const planted = plant(cleanDocument, "The Git provider", "The forge");

    expect(checkSte(planted, forbiddenSynonyms)).toEqual([
      { line: 3, rule: "forbidden-synonym", message: 'Write "Git provider", not "forge".' },
    ]);
  });

  it("finds a forbidden synonym as a whole word only", () => {
    const planted = plant(cleanDocument, "The Git provider", "A forged value and forge-like");

    expect(rulesFound(planted)).toEqual([]);
  });

  it("finds a planted Latin abbreviation", () => {
    const planted = plant(cleanDocument, "for example", "e.g.");

    expect(
      checkSte(planted, forbiddenSynonyms).map((finding) => [finding.line, finding.rule]),
    ).toEqual([[3, "KZ-5"]]);
  });

  it("finds a planted heading of more than ten words", () => {
    const planted = plant(
      cleanDocument,
      "seven words only here",
      "seven words only here and then four more",
    );

    expect(
      checkSte(planted, forbiddenSynonyms).map((finding) => [finding.line, finding.rule]),
    ).toEqual([[5, "heading-cap"]]);
  });

  it("does not count a dash or a section number as a word of a heading", () => {
    const heading = "## 8.2 One two three four five six seven eight — nine ten";
    const planted = plant(cleanDocument, "## A heading of seven words only here", heading);

    expect(rulesFound(planted)).toEqual([]);
  });

  it("ignores code, a quoted mention and a link target", () => {
    const ignored = [
      "Use `e.g.` in code and write the `forge` name.",
      'Write "for example", not "e.g.", and not "the forge".',
      "See [the page](docs/forge.md).",
      "```",
      "i.e. the forge, in a fence",
      "```",
    ].join("\n");
    const withPathTerm = [
      ...forbiddenSynonyms,
      { use: "Git provider", forbidden: "docs/forge.md" },
    ];

    expect(checkSte(ignored, withPathTerm)).toEqual([]);
  });
});

describe("the default scope", () => {
  it.each(["README.md", "docs/reference/MODEL.md", "packages/kzkt/CHANGELOG.md", "CLAUDE.md"])(
    "includes %s",
    (trackedPath) => {
      expect(isInDefaultScope(trackedPath)).toBe(true);
    },
  );

  it.each([
    "docs/adr/001-a-server-and-an-account.md",
    "docs/roadmaps/01-the-thing-runs.md",
    "docs/evidence/scope-model-trust.md",
    "docs/evidence/testbeds/vocabulary/scout-reports.md",
    "src/app/page.tsx",
  ])("leaves out %s", (trackedPath) => {
    expect(isInDefaultScope(trackedPath)).toBe(false);
  });

  it("leaves out the case study and the article on how it was built, by name", () => {
    expect(plainEnglishFiles).toEqual([
      "docs/case-study/black-friday.md",
      "docs/how-it-was-built.md",
    ]);
    expect(plainEnglishFiles.filter(isInDefaultScope)).toEqual([]);
  });

  it("leaves out no other markdown file, so a neighbour of the two is still checked", () => {
    const neighbours = [
      "docs/case-study.md",
      "docs/case-study/notes.md",
      "docs/case-study-notes.md",
      "docs/how-it-was-built-2.md",
      "docs/reference/case-study.md",
    ];

    expect(neighbours.filter(isInDefaultScope)).toEqual(neighbours);
  });
});

describe("the exit code when the table of forbidden words is missing", () => {
  const glossary = readFileSync("docs/reference/GLOSSARY.md", "utf8");

  it("is 2 when the heading of the table is renamed, and the message names the file", () => {
    const renamed = plant(glossary, "### Words to avoid in prose", "### Words to avoid");
    const folder = mkdtempSync(join(tmpdir(), "kzkt-ste-"));
    const glossaryPath = join(folder, "GLOSSARY.md");
    writeFileSync(glossaryPath, renamed, "utf8");
    const written: string[] = [];
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation((text) => {
      written.push(String(text));
      return true;
    });

    try {
      expect(main(["--glossary", glossaryPath, "README.md"])).toBe(2);
    } finally {
      stderr.mockRestore();
    }

    expect(written.join("")).toContain(glossaryPath);
    expect(written.join("")).toContain("Words to avoid in prose");
  });

  it("is not 2 for the glossary of this repository", () => {
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      expect(main(["--glossary", "docs/reference/GLOSSARY.md", "README.md"])).not.toBe(2);
    } finally {
      stdout.mockRestore();
    }
  });
});
