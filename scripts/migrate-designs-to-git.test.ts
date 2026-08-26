import { canonicalDesignForm } from "kzkt/design/canonical-form";
import { fromDesignDocument } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { describe, expect, it } from "vitest";

import { planMigration } from "./migrate-designs-to-git";

import type { DesignRow, EntryRow, Person } from "./migrate-designs-to-git";
import type { Design } from "kzkt/design/design";

/**
 * A design's history in Postgres, as the commits that would be written.
 *
 * **The claim is that a log of commands IS a git history**, and the two things
 * worth pinning are the ones a run against the real table cannot check: that a
 * design whose history does not replay stops rather than writing a repository
 * that claims to be it, and that the commits carry the dates and the people the
 * table recorded rather than the moment of migration.
 *
 * `docs/MILESTONE-34.md`. The impure halves — Postgres, and `git` itself — are
 * exercised by running it, which is what a one-off script's real test is.
 */

const OWNER: Person = { name: "Ada", email: "ada@example.test" };
const OTHER: Person = { name: "Bob", email: "bob@example.test" };

const NODE = "n1";

const seed: Design = {
  schema: "sdc/design@1",
  title: "Checkout",
  nodes: [{ id: NODE, component: "traffic.client", replicas: 1 }],
  edges: [],
};

const at = (iso: string): Date => new Date(iso);

const row = (design: Design, overrides: Partial<DesignRow> = {}): DesignRow => ({
  id: "row-1",
  title: "Checkout",
  design,
  workload: null,
  createdAt: at("2026-08-01T09:00:00.000Z"),
  owner: OWNER,
  ...overrides,
});

/** One entry, with the snapshot convention this file inherits: BEFORE the command. */
const entry = (overrides: Partial<EntryRow> & Pick<EntryRow, "logPosition">): EntryRow => ({
  createdAt: at("2026-08-02T10:00:00.000Z"),
  command: { op: "setReplicas", nodeId: NODE, replicas: 3 },
  label: "scaled to 3",
  snapshot: null,
  author: null,
  ...overrides,
});

const scaledTo = (replicas: number): Design => ({
  ...seed,
  nodes: [{ id: NODE, component: "traffic.client", replicas }],
});

/** What a commit's file parses back to — the check the acceptance criterion names. */
const designIn = (text: string): Design => fromDesignDocument(parseDesignText(text).document);

const planned = (plan: ReturnType<typeof planMigration>) => {
  if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.reason}`);
  return plan;
};

describe("a design whose log replays", () => {
  it("becomes one commit per entry, plus the design as it was created", () => {
    const entries = [
      entry({ logPosition: 1, snapshot: seed }),
      entry({
        logPosition: 2,
        command: { op: "setReplicas", nodeId: NODE, replicas: 6 },
        label: "scaled to 6",
      }),
    ];

    const plan = planned(planMigration(row(scaledTo(6)), entries));

    // Two entries, three commits: the extra one is position 0, the design
    // before any command — the one position no entry holds.
    expect(plan.commits).toHaveLength(3);
    expect(plan.commits.map((commit) => commit.message.split("\n")[0])).toEqual([
      "Add design: Checkout",
      "Scaled to 3",
      "Scaled to 6",
    ]);
  });

  it("ends at the design the table holds, compared through the canonical form", () => {
    const stored = scaledTo(6);
    const entries = [
      entry({ logPosition: 1, snapshot: seed }),
      entry({
        logPosition: 2,
        command: { op: "setReplicas", nodeId: NODE, replicas: 6 },
        label: "scaled to 6",
      }),
    ];

    const plan = planned(planMigration(row(stored), entries));
    const last = plan.commits.at(-1);

    // Through the file, not through the replay: a repository whose final tree
    // does not parse back to the row is a repository claiming to be a design
    // it is not.
    expect(canonicalDesignForm(designIn(last?.text ?? ""))).toBe(canonicalDesignForm(stored));
  });

  it("lands the file where a reader looks for it", () => {
    const plan = planned(planMigration(row(seed, { title: "Bob's capacity plan" }), []));

    expect(plan.designPath).toBe("bob-s-capacity-plan.design.yaml");
  });

  it("keeps the moment the edit was made, not the moment it was migrated", () => {
    const entries = [
      entry({ logPosition: 1, snapshot: seed, createdAt: at("2026-08-02T10:00:00.000Z") }),
    ];

    const plan = planned(planMigration(row(scaledTo(3)), entries));

    // A migrated history that all lands at the moment of migration is a
    // history in name only.
    expect(plan.commits[0]?.date.toISOString()).toBe("2026-08-01T09:00:00.000Z");
    expect(plan.commits[1]?.date.toISOString()).toBe("2026-08-02T10:00:00.000Z");
  });

  it("attributes each commit to whoever made that edit", () => {
    const entries = [
      entry({ logPosition: 1, snapshot: seed, author: OTHER }),
      entry({
        logPosition: 2,
        command: { op: "setReplicas", nodeId: NODE, replicas: 6 },
        label: "scaled to 6",
      }),
    ];

    const plan = planned(planMigration(row(scaledTo(6)), entries));

    // The owner is the fallback rather than the answer: `author_id` is
    // `SetNull`, so an entry whose author's account is gone still has to be
    // attributed to somebody.
    expect(plan.commits.map((commit) => commit.author.name)).toEqual(["Ada", "Bob", "Ada"]);
  });

  /**
   * `undoes_log_position` is not read, and does not need to be: Phase 15's undo
   * writes its own label, so the column and the sentence say the same thing and
   * only one of them is what a `git log` shows.
   */
  it("says an undo is an undo, because that is what happened", () => {
    const entries = [
      entry({ logPosition: 1, snapshot: seed }),
      entry({
        logPosition: 2,
        command: { op: "setReplicas", nodeId: NODE, replicas: 1 },
        label: "undid scaled to 3",
      }),
    ];

    const plan = planned(planMigration(row(seed), entries));

    expect(plan.commits.at(-1)?.message).toBe("Undid scaled to 3");
  });
});

describe("a design with no history at all", () => {
  it("gets one commit, and the message says why there is only one", () => {
    const plan = planned(planMigration(row(scaledTo(4)), []));
    const only = plan.commits[0];

    expect(plan.commits).toHaveLength(1);
    expect(only?.message).toContain("no recorded history");
    expect(canonicalDesignForm(designIn(only?.text ?? ""))).toBe(canonicalDesignForm(scaledTo(4)));
  });
});

describe("a design whose log does not replay", () => {
  it("stops at the command that would not apply, naming it", () => {
    const entries = [
      entry({ logPosition: 1, snapshot: seed }),
      entry({
        logPosition: 2,
        command: { op: "setReplicas", nodeId: "gone", replicas: 6 },
        label: "scaled a node that is not there",
      }),
    ];

    const plan = planMigration(row(scaledTo(3)), entries);

    // Stopping rather than falling back to one snapshot commit: a repository
    // with a single commit looks complete, and the record is the whole reason
    // this beats an export.
    expect(plan.kind).toBe("stopped");
    expect(plan.kind === "stopped" && plan.at).toBe(2);
    expect(plan.kind === "stopped" && plan.reason).toContain("scaled a node that is not there");
  });

  it("stops when the replay ends somewhere other than the table's design", () => {
    const entries = [entry({ logPosition: 1, snapshot: seed })];

    // The log says 3 and the row says 9. One of them is wrong and a script
    // cannot know which, so it writes nothing and leaves both where they are.
    const plan = planMigration(row(scaledTo(9)), entries);

    expect(plan.kind).toBe("stopped");
    expect(plan.kind === "stopped" && plan.reason).toContain("not the design in the table");
  });

  it("stops when position 1 carries no snapshot, since there is nothing to start from", () => {
    const plan = planMigration(row(scaledTo(3)), [entry({ logPosition: 1 })]);

    expect(plan.kind).toBe("stopped");
    expect(plan.kind === "stopped" && plan.at).toBe(1);
  });
});
