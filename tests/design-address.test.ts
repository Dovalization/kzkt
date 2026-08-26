import { describe, expect, it } from "vitest";

import {
  type DesignAddress,
  designAddressSegments,
  parseDesignAddress,
} from "@/git-provider/repository";

/**
 * A repository and a design, written as path segments and read back.
 *
 * **The one piece of Phase 38 where being wrong is silent.** Every other part
 * of the move either compiles or 404s; a parser that mis-splits opens a
 * plausible repository that is not the one asked for, and nothing on the page
 * says so. `docs/MILESTONE-38.md`
 */

const roundTrips = (address: DesignAddress) => parseDesignAddress(designAddressSegments(address));

describe("an address survives the round trip", () => {
  it("carries a repository with no design", () => {
    const address = {
      kind: "repository",
      host: "github.com",
      projectPath: "Dovalization/test-kzkt-repo",
    } as const;

    expect(designAddressSegments(address)).toEqual([
      "github.com",
      "Dovalization",
      "test-kzkt-repo",
    ]);
    expect(roundTrips(address)).toEqual(address);
  });

  it("carries a design, separated", () => {
    const address = {
      kind: "design",
      host: "github.com",
      projectPath: "Dovalization/test-kzkt-repo",
      design: "systems/checkout",
    } as const;

    expect(designAddressSegments(address)).toEqual([
      "github.com",
      "Dovalization",
      "test-kzkt-repo",
      "-",
      "systems",
      "checkout",
    ]);
    expect(roundTrips(address)).toEqual(address);
  });

  it("carries a GitLab group that nests, which is why the separator exists", () => {
    // Without `/-/` this is unreadable: nothing says where the project path
    // stopped and the design began, and both nest arbitrarily.
    const address = {
      kind: "design",
      host: "gitlab.com",
      projectPath: "acme/platform/billing",
      design: "edge/cache",
    } as const;

    expect(roundTrips(address)).toEqual(address);
  });

  it("carries a self-hosted provider on a port", () => {
    const address = {
      kind: "repository",
      host: "ghe.acme.test:8443",
      projectPath: "infra/topology",
    } as const;

    expect(roundTrips(address)).toEqual(address);
  });

  it("carries a design whose name is one segment", () => {
    const address = {
      kind: "design",
      host: "github.com",
      projectPath: "a/b",
      design: "orders-write-path",
    } as const;

    expect(roundTrips(address)).toEqual(address);
  });
});

describe("a host on its own is the third depth, not a truncation", () => {
  it("reads as the host", () => {
    // What makes every prefix of a design's URL a page: dropping the design
    // gives the repository, dropping the project path gives this.
    const address = { kind: "host", host: "github.com" } as const;

    expect(designAddressSegments(address)).toEqual(["github.com"]);
    expect(roundTrips(address)).toEqual(address);
  });

  it("refuses a separator straight after the host", () => {
    expect(parseDesignAddress(["github.com", "-", "design"])).toBeUndefined();
  });
});

describe("an address that cannot be trusted is refused", () => {
  it("refuses a project path of one segment", () => {
    // `ProjectPath` is two-or-more, so `github.com/owner` names no repository.
    expect(parseDesignAddress(["github.com", "owner"])).toBeUndefined();
  });

  it("refuses nothing at all", () => {
    expect(parseDesignAddress([])).toBeUndefined();
  });

  it("refuses a separator with no design after it", () => {
    // A truncated URL rather than the repository. Answering with the repository
    // would open a different page from the one that was asked for.
    expect(parseDesignAddress(["github.com", "owner", "repo", "-"])).toBeUndefined();
  });

  it("refuses a separator before the project path is whole", () => {
    expect(parseDesignAddress(["github.com", "owner", "-", "design"])).toBeUndefined();
  });

  it("refuses a host that is a URL rather than a hostname", () => {
    expect(parseDesignAddress(["https://github.com", "owner", "repo"])).toBeUndefined();
  });

  it("refuses a host with a path in it", () => {
    expect(parseDesignAddress(["github.com/owner", "repo", "name"])).toBeUndefined();
  });
});

describe("the first separator wins, which is GitLab's rule", () => {
  it("reads a later dash as part of the design", () => {
    const parsed = parseDesignAddress([
      "gitlab.com",
      "acme",
      "platform",
      "-",
      "edge",
      "-",
      "cache",
    ]);

    expect(parsed).toEqual({
      kind: "design",
      host: "gitlab.com",
      projectPath: "acme/platform",
      design: "edge/-/cache",
    });
  });

  it("cannot address a repository whose last segment is a bare dash", () => {
    // The trade GitLab makes too, and the reason it reserves the name. Stated
    // as a test rather than left to be discovered: the dash is read as the
    // separator, so this is a project path of one segment and refused.
    expect(parseDesignAddress(["github.com", "owner", "-"])).toBeUndefined();
  });
});

describe("the host is normalised the way a connection key is", () => {
  it("lower-cases, so one repository has one address", () => {
    // `GitProviderHost` does this, and agreeing with it is the point: an
    // address that parsed to a different host from `connectionKey` would 404
    // on a connection that exists.
    const parsed = parseDesignAddress(["GitHub.COM", "owner", "repo"]);

    expect(parsed?.host).toBe("github.com");
  });
});
