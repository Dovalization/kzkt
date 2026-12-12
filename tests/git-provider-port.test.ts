import { parseDesignText } from "kzkt/design/format/text";
import { describe, expect, it } from "vitest";

import { buildInstallUrl, toCapability } from "@/git-provider/install";
import { getForeignWriter, isNoteworthy } from "@/git-provider/provenance";
import { getRetryAfterMs, isRateLimited, toBudget } from "@/git-provider/rate-limit";
import {
  buildRepositoryKey,
  buildRepositoryUrl,
  getRepositoryName,
  getRepositoryOwner,
  ProjectPath,
  Repository,
} from "@/git-provider/repository";

import type { ProviderRepository } from "@/git-provider/port";

/**
 * The pure half of the Git provider port.
 *
 * Everything above `storage/` is testable with no network, which is the claim
 * Phase 30 makes about the context and the reason the split is
 * where it is. What is NOT here is the adapter: it speaks HTTP, and a test of
 * it against a mocked `fetch` proves that our mock matches our code rather than
 * that our code matches GitHub.
 */

const NOW_MS = 1_700_000_000_000;

const headers = (entries: Record<string, string>) => ({
  get: (name: string) => entries[name.toLowerCase()] ?? null,
});

describe("a repository as a value", () => {
  it("keeps the project path whole, because on one provider splitting it is a lie", () => {
    // GitLab projects nest arbitrarily deep, so `{ owner, repo }` is a GitHub
    // assumption. ADR-028.
    const nested = Repository.parse({
      gitProvider: "gitlab",
      host: "git.acme.test",
      projectPath: "acme/platform/infra/topology",
    });

    expect(nested.projectPath).toBe("acme/platform/infra/topology");
    expect(getRepositoryName(nested)).toBe("topology");
    expect(getRepositoryOwner(nested)).toBe("acme/platform/infra");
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

    expect(buildRepositoryKey(enterprise)).toBe("github:ghe.acme.test:platform/topology");
    expect(buildRepositoryUrl(enterprise)).toBe("https://ghe.acme.test/platform/topology");
  });

  it("refuses a path that is a URL, or a single segment, or has a stray slash", () => {
    expect(ProjectPath.safeParse("https://github.com/octocat/hello").success).toBe(false);
    expect(ProjectPath.safeParse("octocat").success).toBe(false);
    expect(ProjectPath.safeParse("/octocat/hello").success).toBe(false);
    expect(ProjectPath.safeParse("octocat/hello/").success).toBe(false);
    expect(ProjectPath.safeParse("octocat/hello").success).toBe(true);
  });
});

describe("whether a connection can see a repository", () => {
  const repository = (projectPath: string): ProviderRepository => ({
    repository: { gitProvider: "github", host: "github.com", projectPath },
    defaultBranch: "main",
    isPrivate: false,
  });

  const listed = (repositories: ProviderRepository[]) =>
    ({ kind: "listed", repositories }) as const;

  it("is `repos` exactly when it can see one", () => {
    expect(toCapability(listed([repository("octocat/hello")]), "identity")).toBe("repositories");
  });

  it("is `identity` when an installation granted access to nothing", () => {
    // The case a recorded flag would get wrong. Somebody who completes the
    // install and picks no repositories has authorised an app that can read
    // nothing, and telling them they are done is telling them the wrong thing.
    expect(toCapability(listed([]), "repositories")).toBe("identity");
  });

  it("keeps the capability that the connection holds when the listing failed", () => {
    // A rate limit or an outage is not evidence that access went away. Before
    // this, the host page read a failed listing as zero repositories and
    // showed a connection with access as one that needs the install again.
    expect(toCapability({ kind: "unavailable" }, "repositories")).toBe("repositories");
    expect(toCapability({ kind: "unauthorized" }, "repositories")).toBe("repositories");
  });
});

describe("where to send somebody to grant repository access", () => {
  it("is built from the connection's host, not from github.com", () => {
    // A self-hosted Enterprise Server serves this path on its own domain, the
    // same reason `buildEndpoints` takes a host.
    expect(buildInstallUrl({ AUTH_GITHUB_APP_SLUG: "kzkt" }, "ghe.acme.test")).toBe(
      "https://ghe.acme.test/apps/kzkt/installations/new",
    );
  });

  it("is nothing when no App is registered, so nothing is offered", () => {
    // A deployment that registered an OAuth App has nothing to install, and a
    // button that goes to a 404 is worse than no button.
    expect(buildInstallUrl({}, "github.com")).toBeUndefined();
  });
});

describe("what is left of the rate-limit budget", () => {
  it("reads all three or none, so nobody does arithmetic on half of one", () => {
    expect(
      toBudget(
        headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "4999",
          "x-ratelimit-reset": "1700000060",
        }),
      ),
    ).toEqual({ requestLimit: 5000, requestsRemaining: 4999, resetAtMs: 1_700_000_060_000 });

    expect(toBudget(headers({ "x-ratelimit-remaining": "4999" }))).toBeUndefined();
  });

  it("prefers `retry-after`, which is the SECONDARY limit and a duration", () => {
    // The two headers are not interchangeable: `retry-after` is seconds to
    // wait, `x-ratelimit-reset` is a timestamp. Reading one as the other is off
    // by fifty years.
    expect(getRetryAfterMs(headers({ "retry-after": "60" }), NOW_MS)).toBe(60_000);
  });

  it("says nothing about waiting while the budget still has room", () => {
    expect(
      getRetryAfterMs(
        headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "10",
          "x-ratelimit-reset": "1700000060",
        }),
        NOW_MS,
      ),
    ).toBeUndefined();
  });

  it("waits out the window once the budget is actually gone", () => {
    expect(
      getRetryAfterMs(
        headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1700000060",
        }),
        NOW_MS,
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
    expect(getRetryAfterMs(headers({ "retry-after": "-60" }), NOW_MS)).toBe(0);
  });

  it("never returns a negative wait, however wrong the local clock is", () => {
    expect(
      getRetryAfterMs(
        headers({
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": "1699999000",
        }),
        NOW_MS,
      ),
    ).toBe(0);
  });

  it("tells an exhausted budget apart from a permission problem", () => {
    // GitHub answers both with 403, which is the trap: reading an exhausted
    // budget as "you may not read this" sends somebody to fix an installation
    // when they should wait ninety seconds.
    expect(isRateLimited(403, headers({ "retry-after": "60" }), NOW_MS)).toBe(true);
    expect(isRateLimited(403, headers({}), NOW_MS)).toBe(false);
    expect(isRateLimited(404, headers({ "retry-after": "60" }), NOW_MS)).toBe(false);
  });
});

describe("what a file says about where it came from", () => {
  it("says nothing at all in the common case", () => {
    // FORMAT §5.2 forbids stamping `writtenBy` on an ordinary write —
    // otherwise every design in a repository is dirtied on every upgrade. So
    // absence is normal and a badge on every design would be one nobody reads.
    expect(isNoteworthy({ writtenBy: undefined, migratedFromSchemaVersion: undefined })).toBe(
      false,
    );
  });

  it("does not call a previous version of ourselves foreign", () => {
    // A version is not a different tool. `kzkt@1.3.0` writing a file this build
    // reads is an upgrade, and marking it would put a banner on every file in a
    // repository that a previous release had touched.
    expect(getForeignWriter("kzkt@1.3.0")).toBeUndefined();
    expect(getForeignWriter("kzkt")).toBeUndefined();
  });

  it("names another tool, rather than only flagging one", () => {
    // Which tool is the question a user actually has: it decides whether to
    // trust the file's conformance to FORMAT.
    expect(getForeignWriter("some-other-tool@2.0.0")).toBe("some-other-tool@2.0.0");
    expect(
      isNoteworthy({ writtenBy: "some-other-tool@2.0.0", migratedFromSchemaVersion: undefined }),
    ).toBe(true);
  });

  it("marks a file of the old line, and not the same file once `kzkt fmt` converted it", () => {
    // `kzkt fmt` stamps `migratedFrom`, and the stamp is a record rather than a migration:
    // the converted file is current, so it carries no badge.
    const old = parseDesignText("schema: sdc/design@5\ntitle: Old\nnodes: {}\nedges: {}\n");
    const converted = parseDesignText(
      [
        "schema: kzkt/design@1",
        "meta:",
        "  writtenBy: kzkt@0.3.0",
        "  migratedFrom: sdc/design@5",
        "title: Old",
        "nodes: {}",
        "edges: {}",
        "",
      ].join("\n"),
    );

    expect(old.migratedFromSchemaVersion).toBe(5);
    expect(converted.migratedFromSchemaVersion).toBeUndefined();
    expect(
      isNoteworthy({
        writtenBy: converted.document.meta?.writtenBy,
        migratedFromSchemaVersion: converted.migratedFromSchemaVersion,
      }),
    ).toBe(false);
  });

  it("keeps a migration separate from a foreign writer", () => {
    // Two different questions. Another tool having migrated it asks whether
    // that tool agrees with the spec; this build having migrated it asks
    // whether the repository is holding an old schema.
    expect(isNoteworthy({ writtenBy: undefined, migratedFromSchemaVersion: 0 })).toBe(true);
  });
});
