import { designNameFrom, designPathFrom, isDesignPath } from "kzkt/design/format/discover";
import { fromDesignDocument, workloadFrom } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { createSeedDesign } from "kzkt/design/new-design";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { commitMessage, draftCheckpointMessage, wipMessage } from "@/git-provider/commit-message";
import { designPathFor, fileNameFrom } from "@/git-provider/design-path";
import { designFile } from "@/git-provider/storage/write-design";
import { needsAttention, syncStateFrom } from "@/git-provider/sync-state";

import type { SyncInputs } from "@/git-provider/sync-state";
import type { HistoryEntry } from "kzkt/design/history";

/**
 * The write half, everywhere it can be decided without a network.
 *
 * `writeCommit` itself is not here for the reason Phase 30's adapter is not:
 * it speaks HTTP, and a test against a mocked `fetch` proves the mock matches
 * the code rather than the code matching GitHub.
 */

const entry = (label: string, logPosition: number): HistoryEntry => ({
  logPosition,
  createdAt: "2026-08-20T00:00:00.000Z",
  command: { op: "setReplicas", nodeId: "n1", replicas: 2 },
  label,
});

const inputs = (over: Partial<SyncInputs> = {}): SyncInputs => ({
  hasUnsavedWork: false,
  isCommitting: false,
  lastResult: undefined,
  droppedOnRebase: 0,
  ...over,
});

describe("what a design becomes on the way into a commit", () => {
  const workload = createDefaultWorkload("any");

  /**
   * A seed design has NO layout, which the first draft of this file got wrong
   * and the test caught: `createSeedDesign` only carries one when a starter
   * states it, so nodes fall to a computed position and nothing is written
   * down. It is still a fixture worth having — a design with no layout is
   * complete (invariant 5), and the file it produces has to say so by omitting
   * the key rather than by writing an empty one.
   */
  const seeded = createSeedDesign(() => "00000000-0000-4000-8000-000000000000", "A design");
  const design = {
    ...seeded,
    layout: Object.fromEntries(seeded.nodes.map((node) => [node.id, { x: 0, y: 0 }])),
  };

  it("is written at the path it was given, whole", () => {
    // No join and no name to append, which is the whole of what a design being
    // a file changed here — there is no leading slash to get wrong at the root.
    expect(designFile("systems/checkout.design.yaml", design, workload).path).toBe(
      "systems/checkout.design.yaml",
    );
    expect(designFile("checkout.design.yaml", design, workload).path).toBe("checkout.design.yaml");
  });

  it("states no layout when a design has none, which is every new design", () => {
    // Invariant 5: deleting `layout` entirely must leave a valid, simulable
    // design. An empty `layout:` would be a claim that every node sits at the
    // origin — a lie the format has no way to walk back.
    expect(designFile("checkout.design.yaml", seeded, workload).text).not.toContain("layout:");
  });

  it("round-trips through the format, which is what a reader on the other end does", () => {
    // The only end-to-end claim available without a network: what this writes,
    // `read-design.ts` can read. A format that emitted something its own parser
    // refused would be caught here rather than in a repository.
    const file = designFile("checkout.design.yaml", design, workload);

    const parsed = parseDesignText(file.text).document;
    expect(fromDesignDocument(parsed).title).toBe("A design");
    expect(workloadFrom(parsed)?.rps).toBe(workload.rps);
  });

  it("turns a title into a path somebody will meet in a diff", () => {
    // The name is what a colleague sees in a pull request, so it is lower-case
    // and hyphenated rather than whatever was typed.
    expect(designPathFor("Checkout write path")).toBe("checkout-write-path.design.yaml");
    expect(fileNameFrom("  Ingest fan-out — v3!  ")).toBe("ingest-fan-out-v3");
  });

  it("never produces an empty name, however unlatin the title", () => {
    // Deliberately lossy rather than an error: a design called "決済" gets a
    // name it did not choose, and losing the name in a PATH beats refusing to
    // create the design. The title itself is untouched.
    expect(fileNameFrom("決済")).toBe("design");
    expect(fileNameFrom("")).toBe("design");
    expect(fileNameFrom("---")).toBe("design");
  });

  it("round-trips a name through a path, which is what lets a URL carry one", () => {
    // `docs/FORMAT.md` §3: a design's identity is its path without the
    // extension, and the URL carries the identity rather than the file. The two
    // being exact inverses is what makes that lossless.
    ["checkout", "systems/checkout", "a/b/c/deep"].forEach((name) => {
      expect(designNameFrom(designPathFrom(name))).toBe(name);
      expect(isDesignPath(designPathFrom(name))).toBe(true);
    });
  });

  it("does not treat a file that is only the extension as a design", () => {
    // `.design.yaml` ends with the extension and names the EMPTY design, whose
    // identity `""` is not a thing §3 can spell — two of them in a repository
    // would be one design.
    expect(isDesignPath(".design.yaml")).toBe(false);
    expect(isDesignPath("design.yaml")).toBe(false);
    expect(isDesignPath("a/.design.yaml")).toBe(true);
  });
});

describe("where a design stands with its repository", () => {
  it("is clean when nothing is waiting", () => {
    expect(syncStateFrom(inputs())).toBe("clean");
  });

  it("is dirty when there is work no commit contains", () => {
    // The state that has never existed, because half a second was too short to
    // be worth naming. At thirty seconds it is the point of the indicator.
    expect(syncStateFrom(inputs({ hasUnsavedWork: true }))).toBe("dirty");
  });

  it("says committing rather than dirty while a write is in flight", () => {
    // Something is being done about it, which is what a person needs to know.
    expect(syncStateFrom(inputs({ hasUnsavedWork: true, isCommitting: true }))).toBe("committing");
  });

  it("says unreachable rather than dirty when the last write could not be made", () => {
    // "Unsaved" would suggest waiting is enough. It is not — the reason the
    // work is not durable is the failure.
    expect(
      syncStateFrom(
        inputs({ hasUnsavedWork: true, lastResult: { outcome: "failed", reason: "network" } }),
      ),
    ).toBe("unreachable");

    expect(
      syncStateFrom(
        inputs({ hasUnsavedWork: true, lastResult: { outcome: "rate-limited", retryAfterMs: 60 } }),
      ),
    ).toBe("unreachable");
  });

  it("says behind when the branch moved under us", () => {
    expect(syncStateFrom(inputs({ lastResult: { outcome: "stale" } }))).toBe("behind");
  });

  it("says conflicted above everything, including a write that then succeeded", () => {
    // Work was lost. Nothing competes with that — least of all a later commit
    // landing, which would otherwise paint the indicator clean over the top of
    // commands that never made it.
    expect(
      syncStateFrom(
        inputs({ droppedOnRebase: 2, lastResult: { outcome: "committed", sha: "abc" } }),
      ),
    ).toBe("conflicted");

    expect(syncStateFrom(inputs({ droppedOnRebase: 1, isCommitting: true }))).toBe("conflicted");
  });

  it("asks for attention only where a person can do something", () => {
    // `dirty` every thirty seconds would train people to ignore the indicator
    // that has to work when it matters.
    expect(needsAttention("dirty")).toBe(false);
    expect(needsAttention("committing")).toBe(false);
    expect(needsAttention("behind")).toBe(false);
    expect(needsAttention("conflicted")).toBe(true);
    expect(needsAttention("unreachable")).toBe(true);
  });
});

describe("the message a commit carries", () => {
  it("uses the label itself when one thing happened", () => {
    expect(wipMessage([entry("scaled DB to 9", 1)])).toBe("wip: scaled DB to 9");
    expect(draftCheckpointMessage([entry("scaled DB to 9", 1)])).toEqual({
      subject: "Scaled DB to 9",
      body: "",
    });
  });

  it("collapses a run of the same label, because a drag is a command per frame", () => {
    // Forty "moved node" lines is a message nobody reads past, and a drag
    // produces exactly that.
    const drag = [1, 2, 3, 4].map((position) => entry("moved node", position));

    expect(draftCheckpointMessage([...drag, entry("added cache", 5)])).toEqual({
      subject: "2 changes",
      body: ["- moved node (4)", "- added cache"].join("\n"),
    });
  });

  it("keeps the two parts apart, so no control has to encode a blank line", () => {
    // The first build returned one string with git's subject/body convention
    // baked in, and put it in one input — where the blank line was invisible
    // and one keystroke from gone. Two fields edit two parts; `commitMessage`
    // is the only thing that knows how git joins them.
    const draft = draftCheckpointMessage([entry("added cache", 1), entry("scaled DB to 9", 2)]);

    expect(draft.subject).toBe("2 changes");
    expect(draft.body).toContain("- added cache");
    expect(draft.subject).not.toContain("\n");
  });

  it("joins them the way git does, at the one point that needs one string", () => {
    expect(commitMessage({ subject: "Scaled DB to 9", body: "" })).toBe("Scaled DB to 9");
    expect(commitMessage({ subject: "2 changes", body: "- a\n- b" })).toBe("2 changes\n\n- a\n- b");
  });

  it("falls back rather than committing an empty subject", () => {
    // Reachable: somebody clears the field and presses Commit. A commit with no
    // message is a commit nobody can read in a log.
    expect(commitMessage({ subject: "   ", body: "" })).toBe("Update design");
  });

  it("keeps a WIP subject inside git's own limit", () => {
    const long = entry("a".repeat(200), 1);

    expect(wipMessage([long]).length).toBeLessThanOrEqual(72);
    expect(wipMessage([long]).endsWith("…")).toBe(true);
  });

  it("says something rather than nothing when there is no log", () => {
    // Reachable: the workload is the one change with no command behind it
    // (invariant 4), so a commit can carry a change and an empty log.
    expect(wipMessage([])).toBe("wip: update design");
    expect(draftCheckpointMessage([])).toEqual({ subject: "Update design", body: "" });
  });
});
