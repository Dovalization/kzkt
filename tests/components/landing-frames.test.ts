import { describe, expect, it } from "vitest";

import { getCardBounds } from "@/board/node-geometry";
import { buildProjector } from "@/board/projection";
import { buildLandingExample } from "@/components/landing/landing-example";
import {
  buildStopCamera,
  buildStopLight,
  buildStopShade,
  DEMO_STOPS,
  findStopSubjects,
  type FrameInput,
  mixCamera,
  STOP,
  toBoardArea,
  toStopSubject,
} from "@/components/landing/landing-frames";

const { design } = buildLandingExample();
const subjects = findStopSubjects(design, "ledger", "records");

const toInput = (width: number, height: number): FrameInput => ({
  design,
  drawnBottomPosition: -600,
  subjects,
  screen: { width, height },
  heroBottomPosition: 360,
});

describe("what each stop of the board demo is about", () => {
  it("runs from the caller of the broken node to the end of the board", () => {
    expect([...subjects.run].sort()).toEqual(
      ["history", "ledger", "mailer", "notify", "orders", "records"].sort(),
    );
  });

  it("closes in on the broken node alone", () => {
    expect([...subjects.close]).toEqual(["ledger"]);
  });

  it("shows the fixed node, the next one, and what sits between them", () => {
    expect([...subjects.fix].sort()).toEqual(["history", "ledger", "records"]);
  });
});

describe("the frame of each stop", () => {
  it.each([
    [1440, 900],
    [1920, 1080],
    [1280, 720],
    [390, 844],
  ])("puts every card of the subject inside its area at %i by %i", (width, height) => {
    const input = toInput(width, height);
    DEMO_STOPS.forEach((stop) => {
      const camera = buildStopCamera(stop, input);
      const projector = buildProjector(camera, { width, height });
      const area = toBoardArea({
        stop,
        screen: { width, height },
        heroBottomPosition: input.heroBottomPosition,
      });
      const subject = toStopSubject(stop, subjects) ?? new Set<string>();
      [...subject].forEach((id) => {
        const position = design.layout?.[id];
        if (!position) throw new Error(`no position for ${id}`);
        const box = getCardBounds(position);
        const topLeft = projector.project({ x: box.minX, y: box.maxY });
        const bottomRight = projector.project({ x: box.maxX, y: box.minY });
        expect(topLeft.x).toBeGreaterThanOrEqual(area.left - 1);
        expect(topLeft.y).toBeGreaterThanOrEqual(area.top - 1);
        expect(bottomRight.x).toBeLessThanOrEqual(area.right + 1);
        expect(bottomRight.y).toBeLessThanOrEqual(area.bottom + 1);
      });
    });
  });

  it("puts the text of the close view at the right, so the card is at the left", () => {
    const area = toBoardArea({
      stop: STOP.close,
      screen: { width: 1440, height: 900 },
      heroBottomPosition: 360,
    });
    expect(area.right).toBeLessThan(1440 / 2 + 400);
    expect(
      toBoardArea({ stop: STOP.run, screen: { width: 1440, height: 900 }, heroBottomPosition: 360 })
        .left,
    ).toBeGreaterThan(300);
  });

  it("draws the close view larger than the run", () => {
    const input = toInput(1440, 900);
    expect(buildStopCamera(2, input).zoom).toBeGreaterThan(buildStopCamera(1, input).zoom * 2);
  });
});

describe("a screen shorter than the hero and its bar", () => {
  it.each([
    [844, 390],
    [667, 375],
    [1366, 650],
  ])(
    "keeps every camera on the way from the hero at a zoom above zero at %i by %i",
    (width, height) => {
      const input = { ...toInput(width, height), heroBottomPosition: height - 40 };
      const hero = buildStopCamera(STOP.hero, input);
      [...DEMO_STOPS, STOP.end].forEach((stop) => {
        const target = buildStopCamera(stop, input);
        [0, 0.5, 1].forEach((share) => {
          const { zoom, focusX, focusY } = mixCamera(hero, target, share);
          expect(zoom).toBeGreaterThan(0);
          expect(Number.isFinite(focusX + focusY)).toBe(true);
        });
      });
    },
  );
});

describe("the light of a stop", () => {
  const light = buildStopLight(design, subjects.close);

  it("lights the subject and dims every other card", () => {
    expect(light.nodes.get("ledger")).toBe(1);
    design.nodes
      .filter((node) => node.id !== "ledger")
      .forEach((node) => expect(light.nodes.get(node.id)).toBe(0));
  });

  it("half lights an edge into the subject and dims an edge away from it", () => {
    expect(light.edges.get("history-ledger")).toBeGreaterThan(0);
    expect(light.edges.get("history-ledger")).toBeLessThan(1);
    expect(light.edges.get("client-edge")).toBe(0);
  });

  it("lights everything with no subject", () => {
    const all = buildStopLight(design, undefined);
    [...all.nodes.values(), ...all.edges.values()].forEach((level) => expect(level).toBe(1));
  });
});

describe("the shadow round a stop's subject", () => {
  it("is an oval round the subject that reaches the text", () => {
    const input = toInput(1440, 900);
    const camera = buildStopCamera(1, input);
    const shade = buildStopShade(1, input, camera);
    expect(shade).toBeDefined();
    expect(shade?.radiusY).toBeGreaterThan(shade?.radiusX ?? Infinity);
    expect(shade?.stops.at(0)?.[1]).toBe(0);
    expect(shade?.stops.at(-1)?.[1]).toBe(91);
  });

  it("is absent at the hero and at the ending", () => {
    const input = toInput(1440, 900);
    expect(buildStopShade(STOP.hero, input, buildStopCamera(STOP.hero, input))).toBeUndefined();
    expect(buildStopShade(STOP.end, input, buildStopCamera(STOP.end, input))).toBeUndefined();
  });
});

describe("the example's layout for the page", () => {
  it("places every node of the starter, and names no node or edge it does not have", () => {
    const nodeIds = design.nodes.map((node) => node.id).sort();
    const edgeIds = new Set(design.edges.map((edge) => edge.id));

    expect(Object.keys(design.layout ?? {}).sort()).toEqual(nodeIds);
    Object.keys(design.routes ?? {}).forEach((routeId) => expect(edgeIds).toContain(routeId));
  });
});
