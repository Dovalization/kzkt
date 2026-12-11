import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { createNodeCarrying } from "@/board/interaction/node-carrying";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";
import { type CarryGesture, createInteractionStore } from "@/board/store";
import { createDesignStore } from "@/design/store";

/**
 * A carry lands, or is refused and stays in hand (N4, 49.1).
 *
 * The half a unit test can reach, and it is the half that matters: what the
 * DOCUMENT holds after a release. Nothing is written while a carry runs — the
 * board draws the arrangement the drop would leave from a provisional design —
 * so a refusal costs exactly one toast and no edit, and that is the claim below.
 *
 * The other half is that the cards go on following the pointer with no button
 * held, which is a gesture that outlives its pointer-up and needs a pointer.
 */

/** Two cards, a clear board apart. `getExtentSize` is 192×199, so 480 is room. */
const board = () =>
  createDesignStore(
    {
      schema: "sdc/design@1",
      title: "Carrying",
      nodes: [
        { id: "api", component: "compute.app_server", replicas: 1 },
        { id: "store", component: "storage.sql", replicas: 1 },
      ],
      edges: [],
      layout: { api: { x: 0, y: 0 }, store: { x: 480, y: 0 } },
    },
    { rps: 100, segments: [] },
  );

const carrying = () => {
  const design = board();
  const interaction = createInteractionStore();
  const refusals: string[] = [];

  return {
    design,
    interaction,
    refusals,
    ...createNodeCarrying({
      design,
      interaction,
      buildCurrentProjector: () => buildProjector(DEFAULT_CAMERA, { width: 800, height: 600 }),
      onRefused: (reason) => refusals.push(reason),
      components: COMPONENT_REGISTRY,
    }),
  };
};

/** The `api` card in hand, having travelled `travel` since the grab. */
const held = (travel: { x: number; y: number }): CarryGesture => ({
  kind: "move",
  nodeIds: ["api"],
  origins: new Map([["api", { x: 0, y: 0 }]]),
  grabbed: "api",
  grabbedWorld: { x: 0, y: 0 },
  travel,
});

describe("settling a carry", () => {
  it("commits the landing once and ends the gesture", () => {
    const { design, interaction, releaseCarry, refusals } = carrying();
    const gesture = held({ x: 96, y: 48 });
    interaction.getState().setGesture(gesture);

    releaseCarry(gesture);

    expect(design.getState().design.layout?.api).toMatchObject({ x: 96, y: 48 });
    expect(interaction.getState().gesture).toEqual({ kind: "idle" });
    expect(refusals).toEqual([]);
    // One entry, so one Cmd+Z takes the whole drag back.
    expect(design.getState().history).toHaveLength(1);
  });

  it("refuses a landing on another card, writes nothing, and keeps the cards in hand", () => {
    const { design, interaction, releaseCarry, refusals } = carrying();
    const before = design.getState().design;
    // Onto `store`, which sits at 480 — inside the 24-unit margin of its extent.
    const gesture = held({ x: 480, y: 0 });
    interaction.getState().setGesture(gesture);

    releaseCarry(gesture);

    expect(design.getState().design).toBe(before);
    expect(interaction.getState().gesture).toBe(gesture);
    expect(refusals).toHaveLength(1);
  });

  it("says the card is still in hand, and how to put it down", () => {
    const { releaseCarry, refusals } = carrying();

    releaseCarry(held({ x: 480, y: 0 }));

    expect(refusals).toEqual([
      "No room there — that would land on another card. The card is still in your hand. Click a clear spot, or press Esc.",
    ]);
  });

  it("lands the same cards on the next try, which is what outliving the release buys", () => {
    const { design, interaction, releaseCarry } = carrying();
    releaseCarry(held({ x: 480, y: 0 }));
    releaseCarry(held({ x: 96, y: 48 }));

    expect(design.getState().design.layout?.api).toMatchObject({ x: 96, y: 48 });
    expect(interaction.getState().gesture).toEqual({ kind: "idle" });
  });

  it("ends a carry that never left its own cell without writing anything", () => {
    const { design, interaction, releaseCarry } = carrying();
    const before = design.getState().design;
    interaction.getState().setGesture(held({ x: 0, y: 0 }));

    releaseCarry(held({ x: 0, y: 0 }));

    expect(design.getState().design).toBe(before);
    expect(interaction.getState().gesture).toEqual({ kind: "idle" });
    expect(design.getState().history).toHaveLength(0);
  });
});
