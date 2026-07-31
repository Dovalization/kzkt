import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import type { Archetype, ComponentDef } from "@/state/types";

/**
 * The registry files are the test corpus, so they have to stay valid. This is
 * the seed of the registry validator that has to exist before contributions
 * open — coverage of `confidence` across capacity fields cannot be enforced by
 * the type system.
 */

const ARCHETYPES: readonly Archetype[] = [
  "client",
  "proxy",
  "service",
  "datastore",
  "cache",
  "queue",
  "stream",
];

const COMPONENTS_DIR = join(import.meta.dirname, "..", "registry", "components");

const loadComponents = (): { file: string; def: ComponentDef }[] =>
  readdirSync(COMPONENTS_DIR)
    .filter((file) => file.endsWith(".yaml"))
    .map((file) => ({
      file,
      def: parse(readFileSync(join(COMPONENTS_DIR, file), "utf8")) as ComponentDef,
    }));

describe("registry/components", () => {
  const components = loadComponents();

  it("ships a seed corpus", () => {
    expect(components.length).toBeGreaterThanOrEqual(3);
  });

  it.each(components)("$file self-identifies its schema", ({ def }) => {
    expect(def.schema).toBe("sdc/component@1");
  });

  it.each(components)("$file uses a known archetype", ({ def }) => {
    expect(ARCHETYPES).toContain(def.archetype);
  });

  it.each(components)("$file declares ports", ({ def }) => {
    // Ports are load-bearing UI, not validation: drag-from-port is the primary
    // insertion affordance, and `accepts` is what filters the menu.
    const ports = [...(def.ports.in ?? []), ...(def.ports.out ?? [])];
    expect(ports.length).toBeGreaterThan(0);
  });

  it.each(components)("$file only ranks against known archetypes", ({ def }) => {
    const accepted = [...(def.ports.in ?? []), ...(def.ports.out ?? [])].flatMap(
      (port) => port.accepts ?? [],
    );
    accepted.forEach((archetype) => expect(ARCHETYPES).toContain(archetype));
  });

  it.each(components)("$file cites a confidence tier for every capacity number", ({ def }) => {
    // The type system cannot enforce this, which is exactly why it is a test.
    const cited = Object.keys(def.capacity.confidence ?? {});
    const numeric = (["rpsPerReplica", "serviceTimeMs", "hitRate"] as const).filter(
      (field) => def.capacity[field] !== undefined,
    );
    numeric.forEach((field) => expect(cited).toContain(field));
  });

  it("has unique ids", () => {
    const ids = components.map(({ def }) => def.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
