import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { Archetype } from "@/engine/schema";
import { loadComponentRegistry } from "@/lib/registry";
import { parseComponentFile } from "@/lib/registry-yaml";

/**
 * The registry files are the test corpus, so they have to stay valid.
 *
 * Shape is no longer asserted here — `ComponentDef` is a Zod schema, so a file
 * that does not match cannot be loaded at all and this suite fails at the call.
 * What is left is what a schema cannot say: that the corpus exists, that ids are
 * unique across files, and that the failure paths produce a message a
 * contributor can act on.
 */

const BROKEN = join(import.meta.dirname, "fixtures", "broken");

const parseBroken = (file: string) =>
  parseComponentFile(readFileSync(join(BROKEN, file), "utf8"), `tests/fixtures/broken/${file}`);

describe("registry/components", () => {
  const registry = loadComponentRegistry();

  it("ships a seed corpus", () => {
    expect(registry.size).toBeGreaterThanOrEqual(3);
  });

  it("covers distinct archetypes", () => {
    // Not a shape check — the schema already rejects an unknown archetype. This
    // asserts the corpus is worth solving against, rather than three services.
    const archetypes = new Set([...registry.values()].map((component) => component.archetype));
    expect(archetypes.size).toBeGreaterThanOrEqual(3);
  });

  it("derives its archetype list from the schema", () => {
    // Guards the drift this file used to carry: a hand-maintained copy of the
    // union that could fall out of step with it silently.
    expect(Archetype.options).toContain("client");
    expect(Archetype.options).toHaveLength(7);
  });

  it("keys every component by its own id", () => {
    [...registry.entries()].forEach(([id, component]) => expect(component.id).toBe(id));
  });
});

describe("a malformed component", () => {
  it("names the file", () => {
    expect(() => parseBroken("unknown-archetype.yaml")).toThrow(
      /tests\/fixtures\/broken\/unknown-archetype\.yaml/,
    );
  });

  it("reports a YAML syntax error as a syntax error", () => {
    expect(() => parseBroken("yaml-syntax.yaml")).toThrow(/\(yaml\)/);
  });

  it("names the field for an unknown archetype", () => {
    // The exact mistake DEVLOG.md records: `worker` is a `service`, not an
    // archetype of its own.
    expect(() => parseBroken("unknown-archetype.yaml")).toThrow(
      /ports\.in\.0\.accepts\.1[\s\S]*expected one of/,
    );
  });

  it("rejects a capacity number with no confidence tier", () => {
    expect(() => parseBroken("uncited-capacity.yaml")).toThrow(
      /capacity\.confidence\.rpsPerReplica[\s\S]*cites no confidence tier/,
    );
  });

  it("rejects a confidence tier for a capacity field that is not set", () => {
    // The direction the old test could not see: a citation for a field the
    // component never states reads as diligence and means nothing.
    expect(() => parseBroken("orphan-confidence.yaml")).toThrow(
      /capacity\.confidence\.hitRate[\s\S]*does not set/,
    );
  });

  it("rejects a component with no ports", () => {
    expect(() => parseBroken("no-ports.yaml")).toThrow(/ports[\s\S]*declares no ports/);
  });
});
