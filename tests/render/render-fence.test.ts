import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const renderDirectory = path.join(import.meta.dirname, "..", "..", "src", "render");

const renderFiles = readdirSync(renderDirectory, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
  .map((entry) => path.join(entry.parentPath, entry.name));

const isCommentLine = (line: string): boolean => /^\s*(\/\/|\/\*|\*)/.test(line);

const readsTags = (source: string): boolean =>
  source.split("\n").some((line) => !isCommentLine(line) && /\btags\b/.test(line));

describe("the render fence", () => {
  it("finds the render files it checks", () => {
    expect(renderFiles.length).toBeGreaterThan(10);
  });

  it("has no file under src/render reading a group's tags", () => {
    const readers = renderFiles.filter((file) => readsTags(readFileSync(file, "utf8")));

    expect(readers).toEqual([]);
  });

  it("catches a read by property, by destructuring and by key", () => {
    expect(readsTags("const kinds = group.tags;")).toBe(true);
    expect(readsTags("const { tags } = group;")).toBe(true);
    expect(readsTags('const kinds = group["tags"];')).toBe(true);
  });

  it("lets a comment name tags", () => {
    expect(readsTags("// resolved from the tags")).toBe(false);
    expect(readsTags("  * so that render never reads tags")).toBe(false);
  });
});
