import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");

/**
 * The citations that `docs-links.test.ts` cannot see: a section number. A link
 * names a file and an anchor, and a citation such as "`MODEL.md` §8.3" or "item
 * 24 of §8" has neither, so a document that moves a heading leaves it pointing
 * at nothing. This checks the two documents that other files cite by number. * It does not read itself, because its planted citations are meant to be wrong.
 *
 * A bare "§4" in a file is not checked: it names the section of whichever
 * document the sentence is about, and a script cannot tell which.
 */

type CitedDocument = "MODEL" | "FORMAT";

interface Citation {
  readonly line: number;
  readonly text: string;
  readonly document: CitedDocument | "MODEL item";
  readonly number: string;
}

interface SectionNumbers {
  readonly sections: ReadonlySet<string>;
  readonly modelDefectItems: ReadonlySet<string>;
}

const sectionNumberPattern = "\\d+(?:\\.\\d+)*";
const namedSectionPattern = new RegExp(
  `\\b(MODEL|FORMAT)(?:\\.md)?\`?\\)?,? ?§ ?(${sectionNumberPattern})((?:(?:,| and| or) §${sectionNumberPattern})*)`,
  "g",
);
const itemPattern = /\bitems? ((?:\d+(?:, | and | or )?)+) of §8\b/g;

function getSectionNumbers(markdown: string): SectionNumbers {
  const sections = new Set<string>();
  const modelDefectItems = new Set<string>();
  const state = { inDefectSection: false };
  for (const line of markdown.split("\n")) {
    const heading = /^#{2,6} (\d+(?:\.\d+)*)[ .]/.exec(line)?.[1];
    if (heading !== undefined) {
      sections.add(heading);
      state.inDefectSection = heading === "8";
    } else if (/^## /.test(line)) {
      state.inDefectSection = false;
    }
    const item = state.inDefectSection ? /^(\d+)\. /.exec(line)?.[1] : undefined;
    if (item !== undefined) modelDefectItems.add(item);
  }
  return { sections, modelDefectItems };
}

function findCitations(markdown: string, isModelDocument: boolean): Citation[] {
  return markdown.split("\n").flatMap((text, index): Citation[] => {
    const line = index + 1;
    const named = [...text.matchAll(namedSectionPattern)].flatMap((match): Citation[] => {
      const document = match[1] === "MODEL" ? "MODEL" : "FORMAT";
      const continued = [...(match[3] ?? "").matchAll(/§(\d+(?:\.\d+)*)/g)].map(
        (each) => each[1] ?? "",
      );
      return [match[2] ?? "", ...continued].map((number) => ({
        line,
        text: match[0],
        document,
        number: number.replace(/\.$/, ""),
      }));
    });
    const refersToModel = isModelDocument || /\bMODEL\b/.test(text);
    const items = refersToModel
      ? [...text.matchAll(itemPattern)].flatMap((match) =>
          [...(match[1] ?? "").matchAll(/\d+/g)].map((each): Citation => ({
            line,
            text: match[0],
            document: "MODEL item",
            number: each[0],
          })),
        )
      : [];
    return [...named, ...items];
  });
}

function findBrokenCitations(
  file: string,
  markdown: string,
  model: SectionNumbers,
  format: SectionNumbers,
): string[] {
  const isModelDocument = file === "docs/reference/MODEL.md";
  return findCitations(markdown, isModelDocument)
    .filter((citation) => {
      if (citation.document === "MODEL") return !model.sections.has(citation.number);
      if (citation.document === "FORMAT") return !format.sections.has(citation.number);
      return !model.modelDefectItems.has(citation.number);
    })
    .map((citation) => `${file}:${citation.line}: ${citation.text} (no ${citation.number})`);
}

const readTracked = (file: string): string => readFileSync(path.join(repositoryRoot, file), "utf8");

const model = getSectionNumbers(readTracked("docs/reference/MODEL.md"));
const format = getSectionNumbers(readTracked("docs/reference/FORMAT.md"));

const filesWithText = execFileSync("git", ["ls-files"], { cwd: repositoryRoot, encoding: "utf8" })
  .split("\n")
  .filter(
    (file) =>
      /\.(md|mts|ts|tsx|yaml)$/.test(file) &&
      !file.endsWith("registry/generated.ts") &&
      file !== "tests/docs/docs-citations.test.ts",
  );

describe("citations of a section number", () => {
  it("finds the sections and the items of the defect list that the two documents have", () => {
    expect(model.sections.has("8")).toBe(true);
    expect(model.sections.has("2.3")).toBe(true);
    expect(model.modelDefectItems.size).toBeGreaterThan(30);
    expect(format.sections.has("8.5")).toBe(true);
  });

  it("finds a planted citation of a MODEL section that does not exist", () => {
    const planted = "The figure is in `MODEL.md` §2.9 and in MODEL §8.";

    expect(findBrokenCitations("README.md", planted, model, format)).toEqual([
      "README.md:1: MODEL.md` §2.9 (no 2.9)",
    ]);
  });

  it("finds a planted citation of a FORMAT section that does not exist", () => {
    expect(findBrokenCitations("README.md", "See FORMAT §99.", model, format)).toEqual([
      "README.md:1: FORMAT §99 (no 99)",
    ]);
  });

  it("finds a section after the first in a list of sections", () => {
    expect(findBrokenCitations("README.md", "MODEL.md §8 and §77", model, format)).toEqual([
      "README.md:1: MODEL.md §8 and §77 (no 77)",
    ]);
  });

  it("finds a planted item of the defect list that does not exist", () => {
    const planted = "It closed item 18 of §8, and item 999 of §8.";

    expect(findBrokenCitations("docs/reference/MODEL.md", planted, model, format)).toEqual([
      "docs/reference/MODEL.md:1: item 999 of §8 (no 999)",
    ]);
  });

  it("reads an item of §8 as a MODEL item only where the line names MODEL", () => {
    expect(
      findBrokenCitations("README.md", "item 999 of §8 of another file", model, format),
    ).toEqual([]);
    expect(findBrokenCitations("README.md", "MODEL: item 999 of §8", model, format)).toHaveLength(
      1,
    );
  });

  it("finds no broken citation in a tracked file", () => {
    const broken = filesWithText.flatMap((file) =>
      findBrokenCitations(file, readTracked(file), model, format),
    );

    expect(broken).toEqual([]);
  });
});
