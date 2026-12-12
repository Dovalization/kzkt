import { buildSchemaLine, DESIGN_SCHEMA } from "kzkt/design/format/migrate";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const formatPath = path.resolve(import.meta.dirname, "../../docs/reference/FORMAT.md");

describe("FORMAT.md's version line", () => {
  it("names the latest version this build writes", () => {
    const versionLine = readFileSync(formatPath, "utf8")
      .split("\n")
      .find((line) => line.startsWith("**Version `"));
    const latestSchemaLine = buildSchemaLine("design", DESIGN_SCHEMA.latestSchemaVersion);

    expect(versionLine).toMatch(new RegExp(`^\\*\\*Version \`${latestSchemaLine}\`\\.\\*\\*`));
  });
});
