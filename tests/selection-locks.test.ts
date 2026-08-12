import { describe, expect, it } from "vitest";

import {
  createInteractionStore,
  EMPTY_SELECTION,
  isHeldByAnother,
  selectNodes,
  withoutHeldNodes,
} from "@/board/store";

/**
 * The lock is the selection (`docs/MILESTONE-17.md`, step 5).
 *
 * Selecting a node claims it and deselecting releases it, so a node somebody
 * else is holding is one you cannot select — which is the whole of the
 * mutual exclusion. Everything here is that gate: what it lets through, what it
 * turns away, and what it says when it does.
 *
 * The store is driven directly rather than through a pointer. It is
 * `zustand/vanilla` for exactly this reason — the rule that decides whether two
 * people can edit one node should not need a browser to test.
 */

const HELD_BY_THEM = new Map([["api", "them"]]);

const roomWith = (locks: ReadonlyMap<string, string>, selfConnectionId = "me") => {
  const interaction = createInteractionStore();
  interaction.getState().setLocks(locks, selfConnectionId);
  return interaction;
};

describe("withoutHeldNodes", () => {
  it("hands back the same selection when nobody else holds anything", () => {
    const selection = selectNodes(["api", "db"]);

    const gated = withoutHeldNodes(selection, new Map(), "me");

    // Identity, not equality: an unchanged selection must not be a new object,
    // or every lock broadcast re-renders everything subscribed to it.
    expect(gated.selection).toBe(selection);
    expect(gated.refusedBy).toBeNull();
  });

  it("drops a node somebody else holds and names who", () => {
    const gated = withoutHeldNodes(selectNodes(["api", "db"]), HELD_BY_THEM, "me");

    expect([...gated.selection.nodes]).toEqual(["db"]);
    expect(gated.refusedBy).toBe("them");
  });

  it("does not call your own hold a refusal", () => {
    const selection = selectNodes(["api"]);

    const gated = withoutHeldNodes(selection, HELD_BY_THEM, "them");

    expect(gated.selection).toBe(selection);
    expect(gated.refusedBy).toBeNull();
  });

  /** Node-scoped this phase, so an edge or a group is never turned away. */
  it("leaves edges and groups alone", () => {
    const selection = { nodes: new Set(["api"]), edges: new Set(["e1"]), groups: new Set(["g1"]) };

    const gated = withoutHeldNodes(selection, HELD_BY_THEM, "me");

    expect([...gated.selection.edges]).toEqual(["e1"]);
    expect([...gated.selection.groups]).toEqual(["g1"]);
  });

  it("holds nothing when there is no room", () => {
    expect(isHeldByAnother(new Map(), "api", null)).toBe(false);
  });
});

describe("selecting a node somebody else is editing", () => {
  it("refuses it, and says who has it", () => {
    const interaction = roomWith(HELD_BY_THEM);

    interaction.getState().setSelection(selectNodes(["api"]));

    expect([...interaction.getState().selection.nodes]).toEqual([]);
    expect(interaction.getState().selectionRefusal).toEqual({
      holderConnectionId: "them",
      occurrence: 1,
    });
  });

  it("keeps the rest of what was selected", () => {
    const interaction = roomWith(HELD_BY_THEM);

    interaction.getState().setSelection(selectNodes(["api", "db"]));

    expect([...interaction.getState().selection.nodes]).toEqual(["db"]);
  });

  it("says nothing when nothing was refused", () => {
    const interaction = roomWith(HELD_BY_THEM);

    interaction.getState().setSelection(selectNodes(["db"]));

    expect(interaction.getState().selectionRefusal).toBeNull();
  });

  /** Clicking a held node twice is two events, not one already handled. */
  it("counts every refusal", () => {
    const interaction = roomWith(HELD_BY_THEM);

    interaction.getState().setSelection(selectNodes(["api"]));
    interaction.getState().setSelection(selectNodes(["api"]));

    expect(interaction.getState().selectionRefusal?.occurrence).toBe(2);
  });

  it("lets you select a node you hold yourself", () => {
    const interaction = roomWith(HELD_BY_THEM, "them");

    interaction.getState().setSelection(selectNodes(["api"]));

    expect([...interaction.getState().selection.nodes]).toEqual(["api"]);
  });

  it("gates nothing on a board with no room", () => {
    const interaction = createInteractionStore();

    interaction.getState().setSelection(selectNodes(["api"]));

    expect([...interaction.getState().selection.nodes]).toEqual(["api"]);
    expect(interaction.getState().selectionRefusal).toBeNull();
  });
});

describe("a lock arriving for something already selected", () => {
  /**
   * Not the ordinary case — you hold what you have selected — but a reconnect
   * drops every lock this client held, and whoever asked next was granted one
   * while this client still had it on screen.
   */
  it("takes it back, and explains why it went", () => {
    const interaction = createInteractionStore();
    interaction.getState().setSelection(selectNodes(["api", "db"]));

    interaction.getState().setLocks(HELD_BY_THEM, "me");

    expect([...interaction.getState().selection.nodes]).toEqual(["db"]);
    expect(interaction.getState().selectionRefusal?.holderConnectionId).toBe("them");
  });

  it("leaves a selection nobody else holds exactly as it was", () => {
    const interaction = createInteractionStore();
    interaction.getState().setSelection(selectNodes(["db"]));
    const before = interaction.getState().selection;

    interaction.getState().setLocks(HELD_BY_THEM, "me");

    expect(interaction.getState().selection).toBe(before);
    expect(interaction.getState().selectionRefusal).toBeNull();
  });
});

describe("a claim the room refused", () => {
  /**
   * The one case the pre-check cannot catch: two people clicked the same node
   * within a round trip of each other, so this client selected it before
   * hearing that it could not have it.
   */
  it("gives the node back", () => {
    const interaction = createInteractionStore();
    interaction.getState().setSelection(selectNodes(["api", "db"]));
    interaction.getState().setLocks(HELD_BY_THEM, "me");

    interaction.getState().claimRefused("api");

    expect([...interaction.getState().selection.nodes]).toEqual(["db"]);
  });

  it("names the holder from the map the grant already brought", () => {
    const interaction = createInteractionStore();
    interaction.getState().setSelection(selectNodes(["api"]));
    // Deliberately empty: the refusal can beat the broadcast that says who won.
    interaction.getState().setLocks(new Map(), "me");

    interaction.getState().claimRefused("api");

    expect(interaction.getState().selectionRefusal).toEqual({
      holderConnectionId: null,
      occurrence: 1,
    });
  });

  it("says nothing about a node that was not selected anyway", () => {
    const interaction = createInteractionStore();
    interaction.getState().setSelection(EMPTY_SELECTION);

    interaction.getState().claimRefused("api");

    expect(interaction.getState().selectionRefusal).toBeNull();
  });
});
