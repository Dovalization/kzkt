import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const renderDirectory = path.join(import.meta.dirname, "..", "src", "render");

const renderFiles = readdirSync(renderDirectory, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
  .map((entry) => path.join(entry.parentPath, entry.name));

describe("the render fence", () => {
  it("finds the render files it checks", () => {
    expect(renderFiles.length).toBeGreaterThan(10);
  });

  it("has no file under src/render reading a group's tags", () => {
    const readers = renderFiles.filter((file) => /\.tags\b/.test(readFileSync(file, "utf8")));

    expect(readers).toEqual([]);
  });
});
