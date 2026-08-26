import { describe, expect, it } from "vitest";

import { capabilityFrom, installUrlFor } from "@/git-provider/install";
import { foreignWriter, isNoteworthy } from "@/git-provider/provenance";
import { budgetFrom, isRateLimited, retryAfterMs } from "@/git-provider/rate-limit";
import {
  ProjectPath,
  Repository,
  repositoryKey,
  repositoryName,
  repositoryOwner,
  repositoryUrl,
} from "@/git-provider/repository";
import { designCandidatePaths, scanForDesigns } from "@/git-provider/tree";

import type { RepositorySnapshot } from "@/git-provider/port";
import type { TreeListing } from "@/git-provider/port";

/**
 * The pure half of the Git provider port.
 *
 * Everything above `storage/` is testable with no network, which is the claim
 * `docs/MILESTONE-30.md` makes about the context and the reason the split is
 * where it is. What is NOT here is the adapter: it speaks HTTP, and a test of
 * it against a mocked `fetch` proves that our mock matches our code rather than
 * that our code matches GitHub.
 */

const NOW = 1_700_000_000_000;

const headers = (entries: Record<string, string>) => ({
  get: (name: string) => entries[name.toLowerCase()] ?? null,
});

describe("a repository as a value", () => {
  it("keeps the project path whole, because on one provider splitting it is a lie", () => {
    // GitLab projects nest arbitrarily deep, so `{ owner, repo }` is a GitHub
    // assumption. `docs/GIT-NATIVE.md`.
    const nested = Repository.parse({
      gitProvider: "gitlab",
      host: "git.acme.test",
      projectPath: "acme/platform/infra/topology",
    });

    expect(nested.projectPath).toBe("acme/platform/infra/topology");
    expect(repositoryName(nested)).toBe("topology");
    expect(repositoryOwner(nested)).toBe("acme/platform/infra");
  });

  it("carries the host, because no provider host is a constant", () => {
    // Enterprise Server and self-managed GitLab are the norm for the customer
    // this is built for. A repository that does not say which server it is on
    // only works on the hosted one.
    const enterprise = Repository.parse({
      gitProvider: "github",
      host: "ghe.acme.test",
      projectPath: "platform/topology",
    });

    expect(repositoryKey(enterprise)).toBe("github:ghe.acme.test:platform/topology");
    expect(repositoryUrl(enterprise)).toBe("https://ghe.acme.test/platform/topology");
  });

  it("refuses a path that is a URL, or a single segment, or has a stray slash", () => {
    expect(ProjectPath.safeParse("https://github.com/octocat/hello").success).toBe(false);
    expect(ProjectPath.safeParse("octocat").success).toBe(false);
    expect(ProjectPath.safeParse("/octocat/hello").success).toBe(false);
    expect(ProjectPath.safeParse("octocat/hello/").success).toBe(false);
    expect(ProjectPath.safeParse("octocat/hello").success).toBe(true);
  });
});

describe("which paths in a tree are worth reading", () => {
  const listing = (paths: string[], truncated = false): TreeListing => ({
    truncated,
    entries: paths.map((path) => ({ path, type: "blob" as const, sha: "abc" })),
  });

  it("finds a design at any depth, and at the root", () => {
    expect(
      designCandidatePaths(
        listing(["checkout.design.yaml", "systems/ingest.design.yaml", "a/b/c/deep.design.yaml"]),
      ),
    ).toEqual(["a/b/c/deep.design.yaml", "checkout.design.yaml", "systems/ingest.design.yaml"]);
  });

  it("does not match a file that merely ends in the words", () => {
    // A double extension is the whole point: `my-design.yaml` is somebody
    // else's file, and a suffix check without the dot would claim it.
    expect(
      designCandidatePaths(listing(["my-design.yaml", "designs.yaml", ".design.yaml"])),
    ).toEqual([]);
  });

  it("ignores trees, so a DIRECTORY called checkout.design.yaml is not a candidate", () => {
    const withDirectory: TreeListing = {
      truncated: false,
      entries: [{ path: "weird/checkout.design.yaml", type: "tree", sha: "abc" }],
    };

    expect(designCandidatePaths(withDirectory)).toEqual([]);
  });

  it("reports truncation as incompleteness, not as an error", () => {
    // The designs found are real designs. What truncation says is that the list
    // is a FLOOR — rendering it as a failure tells somebody their repository is
    // broken when the provider just stopped walking.
    const scan = scanForDesigns(listing(["checkout.design.yaml"], true));

    expect(scan.paths).toEqual(["checkout.design.yaml"]);
    expect(scan.complete).toBe(false);
  });
});

describe("whether a connection can see a repository", () => {
  const repository = (projectPath: string): RepositorySnapshot => ({
    repository: { gitProvider: "github", host: "github.com", projectPath },
    defaultBranch: "main",
    isPrivate: false,
  });

  it("is `repos` exactly when it can see one", () => {
    expect(capabilityFrom([repository("octocat/hello")])).toBe("repos");
  });

  it("is `identity` when an installation granted access to nothing", () => {
    // The case a recorded flag would get wrong. Somebody who completes the
    // install and picks no repositories has authorised an app that can read
    // nothing, and telling them they are done is telling them the wrong thing.
    expect(capabilityFrom([])).toBe("identity");
  });
});

describe("where to send somebody to grant repository access", () => {
  it("is built from the connection's host, not from github.com", () => {
    // A self-hosted Enterprise Server serves this path on its own domain, the
    // same reason `endpointsFor` takes a host.
    expect(installUrlFor({ AUTH_GITHUB_APP_SLUG: "kzkt" }, "ghe.acme.test")).toBe(
      "https://ghe.acme.test/apps/kzkt/installations/new",
    );
  });

  it("is nothing when no App is registered, so nothing is offered", () => {
    // A deployment that registered an OAuth App has nothing to install, and a
    // button that goes to a 404 is worse than no button.
    expect(installUrlFor({}, "github.com")).toBeUndefined();
  });
});

describe("what is left of the rate-limit budget", () => {
  it("reads all three or none, so nobody does arithmetic on half of one", () => {
    expect(
      budgetFrom(
        headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "4999",
          "x-ratelimit-reset": "1700000060",
        }),
      ),
    ).toEqual({ limit: 5000, remaining: 4999, resetAt: 1_700_000_060_000 });

    expect(budgetFrom(headers({ "x-ratelimit-remaining": "4999" }))).toBeUndefined();
  });

  it("prefers `retry-after`, which is the SECONDARY limit and a duration", () => {
    // The two headers are not interchangeable: `retry-after` is seconds to
    // wait, `x-ratelimit-reset` is a timestamp. Reading one as the other is off
    // by fifty years.
    expect(retryAfterMs(headers({ "retry-after": "60" }), NOW)).toBe(60_000);
  });

  it("says nothing about waiting while the budget still has room", () => {
    expect(
      retryAfterMs(
        headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "10",
          "x-ratelimit-reset": "1700000060",
        }),
        NOW,
      ),
    ).toBeUndefined();
  });

  it("waits out the window once the budget is actually gone", () => {
    expect(
      retryAfterMs(
        headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1700000060",
        }),
        NOW,
      ),
    ).toBe(60_000);
  });

  /**
   * Both branches, because a mutation proved one test was not two.
   *
   * The first draft covered only the reset-timestamp path, so deleting the
   * `Math.max` guarding `retry-after` left everything green. A header is
   * outside this process — the value is whatever arrived — and a negative wait
   * reaching `setTimeout` fires immediately, which is a retry storm rather
   * than a crash and therefore the kind nobody notices.
   */
  it("never returns a negative wait from an absurd `retry-after`", () => {
    expect(retryAfterMs(headers({ "retry-after": "-60" }), NOW)).toBe(0);
  });

  it("never returns a negative wait, however wrong the local clock is", () => {
    expect(
      retryAfterMs(
        headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1699999000",
        }),
        NOW,
      ),
    ).toBe(0);
  });

  it("tells an exhausted budget apart from a permission problem", () => {
    // GitHub answers both with 403, which is the trap: reading an exhausted
    // budget as "you may not read this" sends somebody to fix an installation
    // when they should wait ninety seconds.
    expect(isRateLimited(403, headers({ "retry-after": "60" }), NOW)).toBe(true);
    expect(isRateLimited(403, headers({}), NOW)).toBe(false);
    expect(isRateLimited(404, headers({ "retry-after": "60" }), NOW)).toBe(false);
  });
});

describe("what a file says about where it came from", () => {
  it("says nothing at all in the common case", () => {
    // `docs/FORMAT.md` §5.2 forbids stamping `writtenBy` on an ordinary write —
    // otherwise every design in a repository is dirtied on every upgrade. So
    // absence is normal and a badge on every design would be one nobody reads.
    expect(isNoteworthy({ writtenBy: undefined, migratedFrom: undefined })).toBe(false);
  });

  it("does not call a previous version of ourselves foreign", () => {
    // A version is not a different tool. `kzkt@1.3.0` writing a file this build
    // reads is an upgrade, and marking it would put a banner on every file in a
    // repository that a previous release had touched.
    expect(foreignWriter("kzkt@1.3.0")).toBeUndefined();
    expect(foreignWriter("kzkt")).toBeUndefined();
  });

  it("names another tool, rather than only flagging one", () => {
    // Which tool is the question a reader actually has: it decides whether to
    // trust the file's conformance to `docs/FORMAT.md`.
    expect(foreignWriter("some-other-tool@2.0.0")).toBe("some-other-tool@2.0.0");
    expect(isNoteworthy({ writtenBy: "some-other-tool@2.0.0", migratedFrom: undefined })).toBe(
      true,
    );
  });

  it("keeps a migration separate from a foreign writer", () => {
    // Two different questions. Another tool having migrated it asks whether
    // that tool agrees with the spec; this build having migrated it asks
    // whether the repository is holding an old schema.
    expect(isNoteworthy({ writtenBy: undefined, migratedFrom: 0 })).toBe(true);
  });
});
