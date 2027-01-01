import { readSource } from "kzkt/cli/check";
import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A design file that a released kzkt wrote opens in each later version.
 *
 * Each folder of `released/` has the design files of the repository at the tag of that release.
 * `scripts/upgrade-promise.ts` adds the folder of a new release. A folder never changes.
 */

const RELEASED = join(import.meta.dirname, "released");

const files = readdirSync(RELEASED).flatMap((version) =>
  readdirSync(join(RELEASED, version)).map((name) => join(version, name)),
);

describe("a design file of a released kzkt", () => {
  it("is there for each release since 0.3.0", () => {
    expect(readdirSync(RELEASED)).toEqual(expect.arrayContaining(["0.3.0", "0.4.0"]));
    expect(files.length).toBeGreaterThanOrEqual(4);
  });

  it.each(files)("opens: %s", (file) => {
    const read = readSource(
      { design: { designPath: file }, designText: readFileSync(join(RELEASED, file), "utf8") },
      COMPONENT_REGISTRY,
    );

    expect(read).toMatchObject({ kind: "read" });
  });
});
