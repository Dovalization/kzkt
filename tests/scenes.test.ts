import { describe, expect, it } from "vitest";

import { autosaveSlot } from "@/app/scenes";
import { createSeedDesign } from "@/design/new-design";

import type { CanvasScene } from "@/app/scenes";

const DRAFT: CanvasScene = { name: "draft" };

/** Only the id reaches `autosaveSlot`; the design is what the type needs, not what it reads. */
const design = (id: string): CanvasScene => ({
  name: "design",
  design: { id, design: createSeedDesign(() => crypto.randomUUID()) },
});

const scenario = (scenarioId: string): CanvasScene => ({ name: "scenario", scenarioId });

describe("autosaveSlot", () => {
  it("gives the draft, each design and each scenario a slot of its own", () => {
    // They shared one key once, and opening a cloud design wrote over the
    // anonymous draft — two documents, one key, and the second ate the first.
    expect(autosaveSlot(DRAFT)).toBe("sdc:design");
    expect(autosaveSlot(design("abc"))).toBe("sdc:design:abc");
    expect(autosaveSlot(design("abc"))).not.toBe(autosaveSlot(design("def")));
  });

  it("namespaces a scenario apart from both", () => {
    // Leaving a problem and coming back has to find the work where you left it,
    // without that work being what `/draft` shows.
    expect(autosaveSlot(scenario("feed.read-path"))).toBe("sdc:scenario:feed.read-path");
    expect(autosaveSlot(scenario("feed.read-path"))).not.toBe(autosaveSlot(DRAFT));
  });
});
