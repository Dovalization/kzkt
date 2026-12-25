import { describe, expect, it } from "vitest";

import {
  buildDesignAddressSegments,
  decodeAddressSegments,
  type DesignAddress,
  parseDesignAddress,
} from "@/git-provider/repository";

/**
 * A repository and a design, written as path segments and read back.
 *
 * **The one piece of Phase 38 where being wrong is silent.** Every other part
 * of the move either compiles or 404s; a parser that mis-splits opens a
 * plausible repository that is not the one asked for, and nothing on the page
 * says so. Phase 38
 */

const roundTrips = (address: DesignAddress) =>
  parseDesignAddress(buildDesignAddressSegments(address));

describe("an address survives the round trip", () => {
  it("carries a repository with no design", () => {
    const address = {
      kind: "repository",
      host: "github.com",
      projectPath: "acme/designs",
    } as const;

    expect(buildDesignAddressSegments(address)).toEqual(["github.com", "acme", "designs"]);
    expect(roundTrips(address)).toEqual(address);
  });

  it("carries a design, separated", () => {
    const address = {
      kind: "design",
      host: "github.com",
      projectPath: "acme/designs",
      designName: "systems/checkout",
    } as const;

    expect(buildDesignAddressSegments(address)).toEqual([
      "github.com",
      "acme",
      "designs",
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
      designName: "edge/cache",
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
      designName: "orders-write-path",
    } as const;

    expect(roundTrips(address)).toEqual(address);
  });
});

describe("a host on its own is the third depth, not a truncation", () => {
  it("reads as the host", () => {
    // What makes every prefix of a design's URL a page: dropping the design
    // gives the repository, dropping the project path gives this.
    const address = { kind: "host", host: "github.com" } as const;

    expect(buildDesignAddressSegments(address)).toEqual(["github.com"]);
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
      designName: "edge/-/cache",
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
    // address that parsed to a different host from `buildConnectionKey` would 404
    // on a connection that exists.
    const parsed = parseDesignAddress(["GitHub.COM", "owner", "repo"]);

    expect(parsed?.host).toBe("github.com");
  });
});

/** An address read the way the address page reads its segments: decoded, then parsed. */
const readsAs = (segments: string[]) => {
  const decoded = decodeAddressSegments(segments);
  return decoded === undefined ? undefined : parseDesignAddress(decoded);
};

describe("an address read from escaped segments", () => {
  const address = {
    kind: "design",
    host: "git.acme.test:8443",
    projectPath: "acme/designs",
    designName: "checkout",
  } as const;

  it("reads the same whether its segments arrive encoded or decoded", () => {
    expect(readsAs(["git.acme.test%3A8443", "acme", "designs", "-", "checkout"])).toEqual(address);
    expect(readsAs(["git.acme.test:8443", "acme", "designs", "-", "checkout"])).toEqual(address);
  });

  it("reads as nothing when a segment holds an escape that is not valid", () => {
    expect(readsAs(["git.acme.test%3", "acme", "designs"])).toBeUndefined();
    expect(readsAs(["git.acme.test%ZZ8443", "acme", "designs"])).toBeUndefined();
  });

  it("reads as nothing when a segment holds a % that starts no escape", () => {
    expect(decodeAddressSegments(["github.com", "acme", "50%-off"])).toBeUndefined();
    expect(readsAs(["github.com", "acme", "designs", "-", "100%"])).toBeUndefined();
  });

  it("decodes an escaped % once, so it stays a % rather than becoming the character after it", () => {
    expect(readsAs(["github.com", "acme", "designs", "-", "%2541"])).toMatchObject({
      designName: "%41",
    });
    expect(readsAs(["github.com", "acme", "%2541"])).toMatchObject({ projectPath: "acme/%41" });
    expect(readsAs(["github.com%2541"])).toBeUndefined();
  });
});

describe("a design whose file name holds a character that a URL escapes", () => {
  it("opens under the name of its file", () => {
    const segments = ["github.com", "acme", "designs", "-", "payments%20v2"];
    expect(readsAs(segments)).toMatchObject({ designName: "payments v2" });
  });
});

describe("each part of a name in an address names something", () => {
  const PROJECT = ["github.com", "acme", "designs"];

  it("refuses a design name with a part that is empty, `.` or `..`, after decoding", () => {
    [["..", "x"], ["a", ".", "b"], ["..%2Fx"], ["a%2F%2Fb"], ["%2E%2E%2Fx"]].forEach((design) => {
      expect(readsAs([...PROJECT, "-", ...design])).toBeUndefined();
    });
  });

  it("refuses a design name with a backslash or a control character", () => {
    expect(readsAs([...PROJECT, "-", "a%5Cb"])).toBeUndefined();
    expect(readsAs([...PROJECT, "-", "a%00b"])).toBeUndefined();
    expect(readsAs([...PROJECT, "-", "a%0Ab"])).toBeUndefined();
  });

  it("refuses a project path with a part that is `.` or `..`", () => {
    expect(readsAs(["github.com", "..", ".."])).toBeUndefined();
    expect(readsAs(["github.com", "acme", ".", "-", "plan"])).toBeUndefined();
    expect(readsAs(["github.com", "acme", "a%5Cb"])).toBeUndefined();
  });

  it("reads the names that designs have: spaces, inner dots, accents, folders and a percent", () => {
    const names = {
      "Black%20Friday": "Black Friday",
      "v1.2%20plan": "v1.2 plan",
      "Caf%C3%A9%20orders": "Café orders",
      "50%25%20off": "50% off",
      "...draft": "...draft",
    };
    Object.entries(names).forEach(([segment, designName]) => {
      expect(readsAs([...PROJECT, "-", segment])).toMatchObject({ designName });
    });
    expect(readsAs([...PROJECT, "-", "team", "checkout"])).toMatchObject({
      designName: "team/checkout",
    });
    expect(readsAs([...PROJECT, "-", "team%2Fcheckout"])).toMatchObject({
      designName: "team/checkout",
    });
  });
});
