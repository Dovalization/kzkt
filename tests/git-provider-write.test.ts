import { isDesignPath, toDesignName, toDesignPath } from "kzkt/design/format/discover";
import { fromDesignDocument, toDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { buildCommitMessage, buildDraftCommitMessage } from "@/git-provider/commit-message";
import { toBranchName } from "@/git-provider/commit-message";
import { toDesignPathFromTitle, toFileName } from "@/git-provider/design-path";

/**
 * The write half, everywhere it can be decided without a network.
 *
 * `writeCommit` itself is not here for the reason Phase 30's adapter is not:
 * it speaks HTTP, and a test against a mocked `fetch` proves the mock matches
 * the code rather than the code matching GitHub.
 */

describe("what a design becomes on the way into a commit", () => {
  const workload = buildDefaultWorkload("any");

  /**
   * A seed design has NO layout, which the first draft of this file got wrong
   * and the test caught: `buildSeedDesign` only carries one when a starter
   * states it, so nodes fall to a computed position and nothing is written
   * down. It is still a fixture worth having — a design with no layout is
   * complete (invariant 5), and the file it produces has to say so by omitting
   * the key rather than by writing an empty one.
   */
  const seeded = buildSeedDesign(() => "00000000-0000-4000-8000-000000000000", "A design");
  const design = {
    ...seeded,
    layout: Object.fromEntries(seeded.nodes.map((node) => [node.id, { x: 0, y: 0 }])),
  };

  /*
   * **Against the format directly, because there is no longer a wrapper.**
   * `designFile` turned a design into a `{ path, text }` for a Server Action to
   * hand the provider, and both the action and the port method it fed are gone
   * — a design is written into a clone now, with the path already decided by
   * whoever is writing it. What survived the deletion is the property, which was
   * never about the wrapper. Phase 39.5
   */
  it("states no layout when a design has none, which is every new design", () => {
    // Invariant 5: deleting `layout` entirely must leave a valid, simulable
    // design. An empty `layout:` would be a claim that every node sits at the
    // origin — a lie the format has no way to walk back.
    expect(toDesignText(toDesignDocument(seeded, workload))).not.toContain("layout:");
  });

  it("round-trips through the format, which is what a reader on the other end does", () => {
    // The only end-to-end claim available without a network: what this writes,
    // the same format can read. A format that emitted something its own parser
    // refused would be caught here rather than in a repository.
    const text = toDesignText(toDesignDocument(design, workload));

    const parsed = parseDesignText(text).document;
    expect(fromDesignDocument(parsed).title).toBe("A design");
    expect(toWorkload(parsed)?.rps).toBe(workload.rps);
  });

  it("turns a title into a path somebody will meet in a diff", () => {
    // The name is what a colleague sees in a pull request, so it is lower-case
    // and hyphenated rather than whatever was typed.
    expect(toDesignPathFromTitle("Checkout write path")).toBe("checkout-write-path.design.yaml");
    expect(toFileName("  Ingest fan-out — v3!  ")).toBe("ingest-fan-out-v3");
  });

  it("never produces an empty name, however unlatin the title", () => {
    // Deliberately lossy rather than an error: a design called "決済" gets a
    // name it did not choose, and losing the name in a PATH beats refusing to
    // create the design. The title itself is untouched.
    expect(toFileName("決済")).toBe("design");
    expect(toFileName("")).toBe("design");
    expect(toFileName("---")).toBe("design");
  });

  /* The cut came after the trim, so a separator at character 60 stayed on the end. */
  it("never ends a name in a hyphen when the title is cut", () => {
    const longTitle = `${"a".repeat(59)} b`;

    expect(toFileName(longTitle)).toBe("a".repeat(59));
    expect(toBranchName(longTitle)).toBe("a".repeat(59));
  });

  it("round-trips a name through a path, which is what lets a URL carry one", () => {
    // FORMAT §3: a design's identity is its path without the
    // extension, and the URL carries the identity rather than the file. The two
    // being exact inverses is what makes that lossless.
    ["checkout", "systems/checkout", "a/b/c/deep"].forEach((name) => {
      expect(toDesignName(toDesignPath(name))).toBe(name);
      expect(isDesignPath(toDesignPath(name))).toBe(true);
    });
  });

  it("makes one change the subject, and starts it as a sentence", () => {
    // The lines are the commit log's, which are lower-case after a name.
    expect(buildDraftCommitMessage(["Payments ×2 → ×4"])).toEqual({
      subject: "Payments ×2 → ×4",
      body: "",
    });
    expect(buildDraftCommitMessage(["added cache"]).subject).toBe("Added cache");
  });

  it("keeps the two parts apart, so no control has to encode a blank line", () => {
    // The first build returned one string with git's subject/body convention
    // baked in, and put it in one input — where the blank line was invisible
    // and one keystroke from gone. Two fields edit two parts; `buildCommitMessage`
    // is the only thing that knows how git joins them.
    const draft = buildDraftCommitMessage(["added cache", "DB ×3 → ×9"]);

    expect(draft.subject).toBe("2 changes");
    expect(draft.body).toContain("- added cache");
    expect(draft.subject).not.toContain("\n");
  });

  it("joins them the way git does, at the one point that needs one string", () => {
    expect(buildCommitMessage({ subject: "Scaled DB to 9", body: "" })).toBe("Scaled DB to 9");
    expect(buildCommitMessage({ subject: "2 changes", body: "- a\n- b" })).toBe(
      "2 changes\n\n- a\n- b",
    );
  });

  it("falls back rather than committing an empty subject", () => {
    // Reachable: somebody clears the field and presses Commit. A commit with no
    // message is a commit nobody can read in a log.
    expect(buildCommitMessage({ subject: "   ", body: "" })).toBe("Update design");
  });

  it("says something rather than nothing when the diff has no words for the change", () => {
    // Reachable: a repository with no commit yet has no HEAD to diff against.
    expect(buildDraftCommitMessage([])).toEqual({ subject: "Update design", body: "" });
  });
});
