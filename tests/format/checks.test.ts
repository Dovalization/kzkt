import { isSecretShaped, refuseSecretKeys } from "kzkt/design/format/checks";
import { toDesignDocument } from "kzkt/design/format/document";
import { FormatError } from "kzkt/design/format/errors";
import { parseDesignText, toDesignText } from "kzkt/design/format/text";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { MAXIMAL } from "./maximal";

import type { Design } from "kzkt/design/design";

/**
 * `docs/FORMAT.md` §4.8 — nothing in this format may hold a secret.
 *
 * A check on KEYS and not a scan of values, on both paths. The tension worth
 * keeping in mind while reading these: a refusal here BLOCKS A SAVE, so a false
 * positive is not a warning anybody can dismiss — it is a design that cannot be
 * stored. `no param the corpus declares is refused` below is the guard on that
 * side, and it is the reason the word list has two tiers.
 */

const withParams = (params: Record<string, string | number | boolean>): Design => ({
  ...MAXIMAL,
  nodes: [{ id: "n", component: "traffic.client", replicas: 1, params }],
  edges: [],
  groups: undefined,
  layout: undefined,
});

describe("a key that names a secret", () => {
  it("is refused on the way out, naming the node and the key", () => {
    expect(() => toDesignDocument(withParams({ apiKey: "x" }))).toThrow(
      "design.yaml: nodes.n.params.apiKey — `apiKey` names a secret, and these files live in repositories that may be public",
    );
  });

  it("is refused on the way in as well, so a hand-edited file cannot carry one", () => {
    const clean = toDesignText(toDesignDocument(withParams({ rpsPerReplica: 800 })));

    expect(() => parseDesignText(clean.replace("rpsPerReplica", "db_password"))).toThrow(
      FormatError,
    );
    expect(() => parseDesignText(clean.replace("rpsPerReplica", "db_password"))).toThrow(
      /nodes\.n\.params\.db_password/,
    );
  });

  it("ignores case and separators, which carry no meaning in a key", () => {
    ["apiKey", "api_key", "API-KEY", "api.key"].forEach((key) => {
      expect(isSecretShaped(key), key).toBe(true);
    });
  });

  it("catches the compounds a credential actually arrives as", () => {
    [
      "password",
      "passwd",
      "passphrase",
      "clientSecret",
      "awsSecretAccessKey",
      "credentials",
      "privateKey",
      "accessToken",
      "refreshToken",
      "bearerToken",
      "sessionToken",
    ].forEach((key) => {
      expect(isSecretShaped(key), key).toBe(true);
    });
  });

  it("catches the bare words that are only ever a credential alone", () => {
    ["key", "token", "auth", "authorization", "Token", "AUTH"].forEach((key) => {
      expect(isSecretShaped(key), key).toBe(true);
    });
  });
});

describe("a key that merely contains one of those words", () => {
  /**
   * The two tiers exist for these. `keySkew` is a real param on `cache.redis`
   * today and `tokenBucketSize` is what a rate limiter would declare tomorrow;
   * a substring match on `key` or `token` refuses both, and refusing them means
   * a design nobody can save for a reason that is not true.
   */
  it("is left alone when the word is innocent as a part", () => {
    [
      "keySkew",
      "keys",
      "tokenBucketSize",
      "tokensPerSecond",
      "authorizationTimeoutMs",
      "monkeys",
    ].forEach((key) => {
      expect(isSecretShaped(key), key).toBe(false);
    });
  });

  it("refuses no param the corpus declares", () => {
    // The corpus is the evidence for the tiers, so it is also the regression
    // test for them: a word added to the list that breaks a shipped component
    // fails here rather than in somebody's repository.
    const components = [...loadComponentRegistry().values()];
    expect(components.length).toBeGreaterThan(0);

    const declared = components.flatMap((component) =>
      component.params.map((spec) => `${component.id}.${spec.key}`),
    );
    const refused = declared.filter((each) => isSecretShaped(each.split(".").at(-1) ?? ""));

    expect(refused).toEqual([]);
  });
});

describe("where the check looks", () => {
  it("is `nodes[].params` and nowhere else, because that is the only open key space", () => {
    // A group label, a node label, an owner — none of them is a place a
    // credential would be typed, and all of them are prose a person wrote.
    const labelled: Design = {
      ...MAXIMAL,
      nodes: [{ id: "n", component: "traffic.client", label: "auth", replicas: 1 }],
      edges: [],
      groups: [{ id: "g", label: "secret", tags: ["password"], children: ["n"] }],
      layout: undefined,
    };

    expect(() => toDesignDocument(labelled)).not.toThrow();
  });

  it("names the node it found it on, not just the key", () => {
    expect(() =>
      refuseSecretKeys({ api: {}, worker: { params: { token: "x" } } }, "design.yaml"),
    ).toThrow("design.yaml: nodes.worker.params.token");
  });
});
