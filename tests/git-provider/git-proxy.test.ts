import { describe, expect, it } from "vitest";

import {
  buildUpstream,
  createRateLimiter,
  isWithinSizeCap,
  MAX_BODY_BYTES,
  toAnswerType,
} from "@/git-provider/git-proxy";

/**
 * The guards on the git proxy.
 *
 * **Every case here is a hole that would otherwise be open**, which is why this
 * file is longer than the module. A route that forwards a credential to a host
 * named in its own URL earns that. Phase 39.5, Step 0.
 */

const refs = (host: string, ...rest: string[]) => buildUpstream([host, ...rest], "")?.url;

describe("what the proxy will forward", () => {
  it("builds the upstream URL for git's two endpoints", () => {
    expect(refs("github.com", "owner", "repo.git", "info", "refs")?.href).toBe(
      "https://github.com/owner/repo.git/info/refs",
    );
    expect(refs("github.com", "owner", "repo.git", "git-upload-pack")?.href).toBe(
      "https://github.com/owner/repo.git/git-upload-pack",
    );
    expect(refs("github.com", "owner", "repo.git", "git-receive-pack")?.href).toBe(
      "https://github.com/owner/repo.git/git-receive-pack",
    );
  });

  it("carries the query, which is where the service name lives", () => {
    expect(
      buildUpstream(["github.com", "o", "r.git", "info", "refs"], "?service=git-upload-pack")?.url
        .href,
    ).toBe("https://github.com/o/r.git/info/refs?service=git-upload-pack");
  });

  /*
   * The whole point of the endpoint allow-list. Without it this forwards the
   * REST API and the web UI too, authenticated as the user — a general-purpose
   * proxy for everything the host serves rather than for git.
   */
  it("refuses anything that is not one of git's endpoints", () => {
    expect(refs("github.com", "user", "repos")).toBeUndefined();
    expect(refs("github.com", "owner", "repo", "settings")).toBeUndefined();
    expect(refs("github.com", "login", "oauth", "access_token")).toBeUndefined();
  });

  it("refuses `refs` that is not under `info`", () => {
    expect(refs("github.com", "owner", "repo.git", "heads", "refs")).toBeUndefined();
  });

  it("refuses a path that climbs out of the repository", () => {
    expect(refs("github.com", "owner", "..", "info", "refs")).toBeUndefined();
    expect(refs("github.com", "owner", ".", "info", "refs")).toBeUndefined();
  });

  /*
   * A segment carrying its own slash smuggles a second path past every check
   * above — `owner/../..` arrives as one segment and reads as three.
   */
  it("refuses a segment that hides a path inside itself", () => {
    expect(refs("github.com", "owner/../..", "info", "refs")).toBeUndefined();
  });

  it("refuses a host that is not a hostname", () => {
    expect(refs("evil.com/github.com", "o", "r.git", "info", "refs")).toBeUndefined();
    expect(refs("github.com:8080@evil.com", "o", "r.git", "info", "refs")).toBeUndefined();
    expect(refs("..", "o", "r.git", "info", "refs")).toBeUndefined();
  });

  /*
   * A self-hosted GitLab on a port. The host the connection is looked up by keeps the port, so a
   * token for `gitlab.example.com` is never sent to `gitlab.example.com:8443`.
   */
  it("forwards to a host on a port, and names the connection by host and port", () => {
    const upstream = buildUpstream(["gitlab.example.com:8443", "o", "r.git", "info", "refs"], "");

    expect(upstream?.url.href).toBe("https://gitlab.example.com:8443/o/r.git/info/refs");
    expect(upstream?.host).toBe("gitlab.example.com:8443");
    expect(buildUpstream(["GitHub.com", "o", "r.git", "info", "refs"], "")?.host).toBe(
      "github.com",
    );
  });

  it("refuses what a Git provider host refuses, and a host that only a trim would pass", () => {
    for (const host of [
      "gitlab.example.com:0",
      "gitlab.example.com:65536",
      "gitlab.example.com:",
      "github.com.",
      "-github.com",
      " github.com",
    ]) {
      expect(refs(host, "o", "r.git", "info", "refs"), host).toBeUndefined();
    }
  });

  it("refuses a path too short to name a repository", () => {
    expect(buildUpstream(["github.com"], "")).toBeUndefined();
    expect(buildUpstream([], "")).toBeUndefined();
  });

  /*
   * The one the unit tests missed and a live probe caught. A browser normalises
   * `owner/../info/refs` to `info/refs` before sending, so the `..` guard never
   * sees it — what arrives is a well-formed path that names no repository, and
   * it forwarded a credential to `https://github.com/info/refs`.
   */
  it("refuses an endpoint with no repository in front of it", () => {
    expect(refs("github.com", "info", "refs")).toBeUndefined();
    expect(refs("github.com", "owner", "git-upload-pack")).toBeUndefined();
    expect(refs("github.com", "owner", "repo.git", "git-upload-pack")).toBeDefined();
  });
});

describe("the size cap", () => {
  it("passes a request with no body", () => {
    expect(isWithinSizeCap(null, false)).toBe(true);
  });

  it("passes a packfile under the cap and refuses one over it", () => {
    expect(isWithinSizeCap(String(MAX_BODY_BYTES), true)).toBe(true);
    expect(isWithinSizeCap(String(MAX_BODY_BYTES + 1), true)).toBe(false);
  });

  /* A header somebody wrote by hand, rather than one a git client sent. */
  it("refuses a length that is not a length", () => {
    expect(isWithinSizeCap("nonsense", true)).toBe(false);
    expect(isWithinSizeCap("-1", true)).toBe(false);
  });

  /* `Number("")` is 0, so an empty header read as a body of no bytes. */
  it("refuses an empty length, and one that only a number parser reads", () => {
    expect(isWithinSizeCap("", true)).toBe(false);
    expect(isWithinSizeCap(" ", true)).toBe(false);
    expect(isWithinSizeCap("1e3", true)).toBe(false);
    expect(isWithinSizeCap("0x10", true)).toBe(false);
  });

  /*
   * The hole the cap had while it read `Content-Length` alone: a chunked body
   * declares nothing, so it answered `true` and the route then buffered it
   * whole. The cap only means anything because a declared length is one the
   * HTTP parser enforces.
   */
  it("refuses a body that declares no length", () => {
    expect(isWithinSizeCap(null, true)).toBe(false);
  });
});

describe("the rate limiter", () => {
  it("allows up to the limit and then refuses", () => {
    const limiter = createRateLimiter(3, 1000);

    expect(limiter.tryAcquire("a", 0)).toBe(true);
    expect(limiter.tryAcquire("a", 10)).toBe(true);
    expect(limiter.tryAcquire("a", 20)).toBe(true);
    expect(limiter.tryAcquire("a", 30)).toBe(false);
  });

  it("counts each caller separately", () => {
    const limiter = createRateLimiter(1, 1000);

    expect(limiter.tryAcquire("a", 0)).toBe(true);
    expect(limiter.tryAcquire("a", 1)).toBe(false);
    expect(limiter.tryAcquire("b", 1)).toBe(true);
  });

  it("opens again once the window has passed", () => {
    const limiter = createRateLimiter(1, 1000);

    expect(limiter.tryAcquire("a", 0)).toBe(true);
    expect(limiter.tryAcquire("a", 999)).toBe(false);
    expect(limiter.tryAcquire("a", 1000)).toBe(true);
  });

  /*
   * The map is swept on write rather than by a timer, so a caller who came once
   * and left does not accumulate. Reachable only through behaviour: after the
   * sweep, an expired key behaves like a new one.
   */
  it("forgets a caller whose window has passed", () => {
    const limiter = createRateLimiter(1, 100);

    expect(limiter.tryAcquire("gone", 0)).toBe(true);
    expect(limiter.tryAcquire("other", 500)).toBe(true);
    expect(limiter.tryAcquire("gone", 501)).toBe(true);
  });
});

describe("a path that goes out is exactly the path that was checked", () => {
  it("refuses a segment with a character that no repository path holds", () => {
    [
      ["owner", "repo?", "x", "info", "refs"],
      ["owner", "repo#", "x", "info", "refs"],
      ["owner", "repo", "%2e%2e", "info", "refs"],
      ["owner", "repo", "..\\..\\other", "info", "refs"],
      ["owner", "re po", "info", "refs"],
      ["owner@host", "repo", "info", "refs"],
    ].forEach((rest) => {
      expect(refs("github.com", ...rest)).toBeUndefined();
    });
  });

  it("forwards the names that repositories have: dots, dashes, underscores and nested groups", () => {
    expect(refs("github.com", "acme-co", "my_repo.v2", "info", "refs")?.pathname).toBe(
      "/acme-co/my_repo.v2/info/refs",
    );
    expect(refs("gitlab.com", "group", "sub.group", "project.git", "info", "refs")?.pathname).toBe(
      "/group/sub.group/project.git/info/refs",
    );
  });
});

describe("the type that an answer goes out with", () => {
  it("is git's own only where that is all that the header says", () => {
    const git = "application/x-git-upload-pack-result";

    expect(toAnswerType(git)).toBe(git);
    for (const type of [`text/html,${git}`, `${git}, text/html`, "text/html"]) {
      expect(toAnswerType(type)).toBe("text/plain; charset=utf-8");
    }
  });
});
