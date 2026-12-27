import { isDisjoint, toChangeset } from "kzkt/design/changeset";
import { applyCommand } from "kzkt/design/commands";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createDesignStore } from "@/design/store";

import type { Design, IgnoreEntry } from "kzkt/design/design";
import type { Command } from "kzkt/design/history";

/** What happens to an entry of `ignore` at a node or a call that changes under it. */

const { document } = parseDesignText(readFileSync("designs-template/shop.design.yaml", "utf8"));
const SHOP = fromDesignDocument(document);
const CALL = "api-catalogue";
const RULE = "call.without-timeout";

const after = (design: Design, ...commands: Command[]): Design =>
  commands.reduce((current, command) => applyCommand(current, command).design, design);

const ignore = (rule: string, at?: string): Command =>
  at === undefined
    ? { op: "setIgnore", rule, isIgnored: true }
    : { op: "setIgnore", rule, at, isIgnored: true };

/** The edits of `mine` since `base` on top of `theirs`, as a merge makes them. */
const replay = (base: Design, mine: Design, theirs: Design): Design =>
  toChangeset(base, mine, undefined, [], theirs).reduce((current, { command }) => {
    try {
      return applyCommand(current, command).design;
    } catch {
      return current;
    }
  }, theirs);

describe("an entry at a call that changes", () => {
  const ignoring = after(SHOP, ignore(RULE, CALL));

  it.each([
    [
      "goes to another node",
      { op: "patchEdge", edgeId: CALL, patch: { to: { nodeId: "orders" } } },
    ],
    ["is turned round", { op: "reverseEdge", edgeId: CALL }],
    ["is removed", { op: "removeEdge", edgeId: CALL }],
    ["loses a node at its end", { op: "removeNode", nodeId: "catalogue" }],
  ] satisfies [string, Command][])(
    "goes with a call that %s, and undo brings it back",
    (_how, command) => {
      const forward = applyCommand(ignoring, command);

      expect(forward.design.ignore).toBeUndefined();
      expect(applyCommand(forward.design, forward.inverse).design.ignore).toEqual(ignoring.ignore);
    },
  );

  it("stays on a call whose timeout changes", () => {
    const patched = after(ignoring, { op: "patchEdge", edgeId: CALL, patch: { timeoutMs: 10 } });

    expect(patched.ignore).toEqual(ignoring.ignore);
  });

  it("stays while a node has the id of the removed call", () => {
    const shared: Design = {
      ...SHOP,
      edges: SHOP.edges.map((edge) => (edge.id === CALL ? { ...edge, id: "orders" } : edge)),
      ignore: [{ rule: "scale.little-capacity-left", at: "orders" }],
    };

    const removed = after(shared, { op: "removeEdge", edgeId: "orders" });

    expect(removed.ignore).toEqual(shared.ignore);
  });
});

describe("a merge of two sides with entries", () => {
  const adds = after(SHOP, ignore(RULE, CALL));

  it.each([
    ["removes the call", { op: "removeEdge", edgeId: CALL }],
    ["removes a node at its end", { op: "removeNode", nodeId: "catalogue" }],
    ["moves the call", { op: "patchEdge", edgeId: CALL, patch: { to: { nodeId: "orders" } } }],
  ] satisfies [string, Command][])(
    "keeps no entry at a call where the other side %s, from either side",
    (_how, command) => {
      const changes = after(SHOP, command);

      expect(replay(SHOP, adds, changes).ignore).toBeUndefined();
      expect(replay(SHOP, changes, adds).ignore).toBeUndefined();
      expect(isDisjoint(SHOP, adds, changes)).toBe(false);
    },
  );

  it("keeps the entries of both sides", () => {
    const mine = after(SHOP, ignore(RULE, CALL));
    const theirs = after(SHOP, ignore("retry.storm"));

    for (const merged of [replay(SHOP, mine, theirs), replay(SHOP, theirs, mine)]) {
      expect(merged.ignore).toEqual([{ rule: RULE, at: CALL }, { rule: "retry.storm" }]);
    }
  });

  it("gives the same list from either side, and names no place that is gone", () => {
    const state = { seed: 12345 };
    const random = () => (state.seed = (state.seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const pick = <T>(all: readonly T[]) => all[Math.floor(random() * all.length)] as T;
    const listIds = (design: Design) => [...design.nodes, ...design.edges].map(({ id }) => id);
    const randomCommand = (design: Design): Command => {
      const roll = random();
      if (roll < 0.6) {
        const rule = pick(["a.one", "b.two"]);
        const at = random() < 0.25 ? undefined : pick(listIds(design));
        const isIgnored = random() < 0.7;
        return at === undefined
          ? { op: "setIgnore", rule, isIgnored }
          : { op: "setIgnore", rule, at, isIgnored };
      }
      if (roll < 0.8 && design.nodes.length > 2) {
        return { op: "removeNode", nodeId: pick(design.nodes).id };
      }
      return design.edges.length > 0
        ? { op: "removeEdge", edgeId: pick(design.edges).id }
        : { op: "setTitle", title: "t" };
    };
    const change = (design: Design) =>
      after(design, randomCommand(design), { op: "setTitle", title: "t" });

    for (const _round of Array.from({ length: 300 })) {
      const base = after(
        SHOP,
        ignore("a.one", pick(listIds(SHOP))),
        ignore("b.two", pick(listIds(SHOP))),
      );
      const mine = change(change(base));
      const theirs = change(change(base));
      const merged = [replay(base, mine, theirs), replay(base, theirs, mine)];
      const [one, other] = merged.map((design) => design.ignore ?? []);

      expect(one).toEqual(other);
      const hasPlace = ({ at }: IgnoreEntry, design: Design) =>
        at === undefined || listIds(design).includes(at);
      for (const design of merged) {
        expect((design.ignore ?? []).filter((entry) => !hasPlace(entry, design))).toEqual([]);
      }
    }
  });
});

describe("a replay with no common commit", () => {
  it("adds my entry to the list of the other side", () => {
    const workload = toWorkload(document);
    if (workload === undefined) throw new Error("The template has a workload.");
    const store = createDesignStore(SHOP, workload);
    store.getState().dispatch(ignore("retry.storm", "api-orders"), "ignored");

    store.getState().rebase(after(SHOP, ignore(RULE, CALL)), workload);

    expect(store.getState().design.ignore).toEqual([
      { rule: RULE, at: CALL },
      { rule: "retry.storm", at: "api-orders" },
    ]);
  });
});

describe("a replay of entries", () => {
  const ignoring = after(SHOP, ignore(RULE, CALL));
  const move: Command = { op: "patchEdge", edgeId: CALL, patch: { to: { nodeId: "orders" } } };

  it("keeps an entry that a person set again after a move", () => {
    const moved = after(ignoring, move, ignore(RULE, CALL));

    expect(replay(ignoring, moved, ignoring).ignore).toEqual(ignoring.ignore);
  });

  it.each([
    ["moves the call", move],
    ["removes the call", { op: "removeEdge", edgeId: CALL }],
  ] satisfies [string, Command][])(
    "names the entry that it cannot add where the other side %s",
    (_how, command) => {
      const workload = toWorkload(document);
      if (workload === undefined) throw new Error("The template has a workload.");
      const theirs = after(SHOP, command);
      const edits = toChangeset(SHOP, ignoring, undefined, [], theirs);

      const { dropped } = createDesignStore(theirs, workload)
        .getState()
        .replay(theirs, workload, edits);

      expect(dropped).toEqual([expect.stringContaining(RULE)]);
    },
  );

  it.each([
    ["moves the call", move],
    ["removes the call", { op: "removeEdge", edgeId: CALL }],
    ["removes a node at its end", { op: "removeNode", nodeId: "catalogue" }],
  ] satisfies [string, Command][])(
    "names the entry of the other side that goes because mine %s",
    (_how, command) => {
      const workload = toWorkload(document);
      if (workload === undefined) throw new Error("The template has a workload.");
      const edits = toChangeset(SHOP, after(SHOP, command), undefined, [], ignoring);

      const { dropped } = createDesignStore(ignoring, workload)
        .getState()
        .replay(ignoring, workload, edits);

      expect(dropped).toEqual([expect.stringContaining(RULE)]);
    },
  );

  it("is no conflict where one side adds a node with an entry", () => {
    const mine = after(
      SHOP,
      { op: "addNode", node: { id: "second", componentId: "cache", replicas: 1 } },
      ignore("cache.is-the-store", "second"),
    );

    expect(isDisjoint(SHOP, mine, after(SHOP, { op: "setTitle", title: "Other" }))).toBe(true);
  });

  it("keeps the entry of a node when the other side moves the call of the same id", () => {
    const shared: Design = {
      ...SHOP,
      edges: SHOP.edges.map((edge) => (edge.id === CALL ? { ...edge, id: "orders" } : edge)),
    };
    const mine = after(shared, ignore("scale.little-capacity-left", "orders"));
    const theirs = after(shared, {
      op: "patchEdge",
      edgeId: "orders",
      patch: { to: { nodeId: "client" } },
    });

    expect(replay(shared, mine, theirs).ignore).toEqual(mine.ignore);
  });
});
