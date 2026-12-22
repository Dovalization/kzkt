import { describe, expect, it } from "vitest";

import { toConnectionStanding } from "@/git-provider/connection-standing";

import type { ProviderRepository } from "@/git-provider/port";

/** One reading of a connection, so that no two screens give two reasons for the same state. */

const REPOSITORY: ProviderRepository = {
  repository: { gitProvider: "github", host: "github.com", projectPath: "acme/designs" },
  defaultBranch: "main",
  isPrivate: true,
};

describe("how a connection stands", () => {
  it("is ready where the Git provider lists a repository", () => {
    expect(toConnectionStanding("active", { kind: "listed", repositories: [REPOSITORY] })).toEqual({
      kind: "ready",
      repositories: [REPOSITORY],
    });
  });

  it("has nothing chosen where the list is empty, which is no refusal", () => {
    expect(toConnectionStanding("active", { kind: "listed", repositories: [] })).toEqual({
      kind: "nothing-chosen",
    });
  });

  it("tells a refusal, which a reconnect repairs, from no answer, which it does not", () => {
    expect(toConnectionStanding("active", { kind: "unauthorized" }).kind).toBe("refused");
    expect(toConnectionStanding("active", { kind: "unavailable" }).kind).toBe("no-answer");
    expect(toConnectionStanding("active", undefined).kind).toBe("no-answer");
  });

  it.each(["expired", "revoked"] as const)("is refused where the credential is %s", (kind) => {
    expect(toConnectionStanding(kind, undefined).kind).toBe("refused");
  });

  it("is not served where this deployment has no client, and then no reconnect helps", () => {
    expect(toConnectionStanding("unavailable", undefined).kind).toBe("not-served");
  });
});
