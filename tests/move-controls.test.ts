import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { createMoveControls } from "@/board/interaction/move-controls";
import { buildProjector, type Camera, DEFAULT_CAMERA, type Point } from "@/board/projection";
import { createInteractionStore, type MoveGesture } from "@/board/store";
import { createDesignStore } from "@/design/store";

import type { SnapStep } from "@/board/grid";

/**
 * A move lands, or is refused and stays in hand (N4, 49.1).
 *
 * The half a unit test can reach, and it is the half that matters: what the
 * DOCUMENT holds after a release. Nothing is written while a move runs — the
 * board draws the arrangement the drop would leave from a provisional design —
 * so a refusal costs exactly one toast and no edit, and that is the claim below.
 *
 * The other half is that the cards go on following the pointer with no button
 * held, which is a gesture that outlives its pointer-up and needs a pointer.
 */

/** Two cards, a clear board apart. `getExtentSize` is 192×199, so 480 is room. */
const board = (apiAt: Point = { x: 0, y: 0 }) =>
  createDesignStore(
    {
      title: "Moving",
      nodes: [
        { id: "api", componentId: "app-server", replicas: 1 },
        { id: "store", componentId: "sql-store", replicas: 1 },
      ],
      edges: [],
      layout: { api: { ...apiAt }, store: { x: 480, y: 0 } },
    },
    { rps: 100, requestClasses: [] },
  );

const buildMoveFixture = (apiAt?: Point, camera: Camera = DEFAULT_CAMERA) => {
  const design = board(apiAt);
  const interaction = createInteractionStore();
  const refusals: string[] = [];

  return {
    design,
    interaction,
    refusals,
    ...createMoveControls({
      design,
      interaction,
      buildCurrentProjector: () => buildProjector(camera, { width: 800, height: 600 }),
      onRefused: (reason) => refusals.push(reason),
      components: COMPONENT_REGISTRY,
    }),
  };
};

/** The `api` card in hand, having travelled `travel` since the grab. */
const held = (travel: { x: number; y: number }): MoveGesture => ({
  kind: "move",
  nodeIds: ["api"],
  origins: new Map([["api", { x: 0, y: 0 }]]),
  grabbed: "api",
  grabbedPoint: { x: 0, y: 0 },
  travel,
});

describe("settling a move", () => {
  it("commits the landing once and ends the gesture", () => {
    const { design, interaction, releaseMove, refusals } = buildMoveFixture();
    const gesture = held({ x: 96, y: 48 });
    interaction.getState().setGesture(gesture);

    releaseMove(gesture);

    expect(design.getState().design.layout?.api).toMatchObject({ x: 96, y: 48 });
    expect(interaction.getState().gesture).toEqual({ kind: "idle" });
    expect(refusals).toEqual([]);
    // One entry, so one Cmd+Z takes the whole drag back.
    expect(design.getState().history).toHaveLength(1);
  });

  it("refuses a landing on another card, writes nothing, and keeps the cards in hand", () => {
    const { design, interaction, releaseMove, refusals } = buildMoveFixture();
    const before = design.getState().design;
    // Onto `store`, which sits at 480 — inside the 24-unit margin of its extent.
    const gesture = held({ x: 480, y: 0 });
    interaction.getState().setGesture(gesture);

    releaseMove(gesture);

    expect(design.getState().design).toBe(before);
    expect(interaction.getState().gesture).toBe(gesture);
    expect(refusals).toHaveLength(1);
  });

  it("says the card is still in hand, and how to put it down", () => {
    const { releaseMove, refusals } = buildMoveFixture();

    releaseMove(held({ x: 480, y: 0 }));

    expect(refusals).toEqual([
      "No room there — that would land on another node. The node is still in your hand. Click a clear spot, or press Esc.",
    ]);
  });

  it("lands the same cards on the next try, which is what outliving the release buys", () => {
    const { design, interaction, releaseMove } = buildMoveFixture();
    releaseMove(held({ x: 480, y: 0 }));
    releaseMove(held({ x: 96, y: 48 }));

    expect(design.getState().design.layout?.api).toMatchObject({ x: 96, y: 48 });
    expect(interaction.getState().gesture).toEqual({ kind: "idle" });
  });

  it("ends a move that never left its own cell without writing anything", () => {
    const { design, interaction, releaseMove } = buildMoveFixture();
    const before = design.getState().design;
    interaction.getState().setGesture(held({ x: 0, y: 0 }));

    releaseMove(held({ x: 0, y: 0 }));

    expect(design.getState().design).toBe(before);
    expect(interaction.getState().gesture).toEqual({ kind: "idle" });
    expect(design.getState().history).toHaveLength(0);
  });
});

describe("a press that barely moves", () => {
  /*
   * A card half a step off the grid sits on a rounding midpoint, so a travel of one pixel in
   * the wrong direction once snapped it a whole step. Off a midpoint, the snap absorbs the
   * jitter whether the threshold is there or not, so each row puts its card on one.
   */
  const CARD_AT = { x: 24, y: 0 };

  const pressAndMove = (zoom: number, step: SnapStep, pixels: Point, cardAt: Point = CARD_AT) => {
    const camera = { ...DEFAULT_CAMERA, zoom };
    const fixture = buildMoveFixture(cardAt, camera);
    fixture.interaction.getState().setSnapStep(step);
    const projector = buildProjector(camera, { width: 800, height: 600 });
    const pressed = projector.project(cardAt);
    fixture.moveNodes(
      {
        kind: "move",
        nodeIds: ["api"],
        origins: new Map([["api", cardAt]]),
        grabbed: "api",
        grabbedPoint: cardAt,
        travel: { x: 0, y: 0 },
      },
      { x: pressed.x + pixels.x, y: pressed.y + pixels.y },
    );
    const { gesture } = fixture.interaction.getState();
    if (gesture.kind === "move") fixture.releaseMove(gesture);
    return fixture.design.getState().design.layout?.api;
  };

  it.each([
    [1, 48, 24],
    [1, 24, 12],
    [0.64, 48, 24],
    [0.4, 12, 24],
    [2, 96, 48],
  ] as const)("leaves the card where it was at zoom %s and step %s, from x %s", (zoom, step, x) => {
    const cardAt = { x, y: 0 };

    expect(pressAndMove(zoom, step, { x: -3, y: 2 }, cardAt)).toMatchObject(cardAt);
  });

  it("moves the card once the press travels past the threshold", () => {
    expect(pressAndMove(1, 24, { x: 48, y: 0 })).toMatchObject({ x: 72, y: 0 });
  });
});
