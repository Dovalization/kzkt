import { describe, expect, it } from "vitest";

import {
  type BoardLight,
  getLightLevel,
  toCardTint,
  toEdgeOpacityShare,
  toWordsLevel,
} from "@/board/light";

const LIGHT: BoardLight = {
  nodes: new Map([
    ["orders", 1],
    ["ledger", 0.4],
  ]),
  edges: new Map([["orders-ledger", 0.25]]),
  lift: new Map(),
};

const toChannels = (tint: number) => ({
  red: (tint >> 16) & 0xff,
  green: (tint >> 8) & 0xff,
  blue: tint & 0xff,
});

describe("getLightLevel", () => {
  it("lights everything when no light is set", () => {
    expect(getLightLevel(undefined, "nodes", "orders")).toBe(1);
    expect(getLightLevel(undefined, "edges", "orders-ledger")).toBe(1);
  });

  it("gives a named card or edge its own level", () => {
    expect(getLightLevel(LIGHT, "nodes", "ledger")).toBe(0.4);
    expect(getLightLevel(LIGHT, "edges", "orders-ledger")).toBe(0.25);
  });

  it("leaves dim what a set light does not name", () => {
    expect(getLightLevel(LIGHT, "nodes", "mailer")).toBe(0);
    expect(getLightLevel(LIGHT, "edges", "orders-records")).toBe(0);
  });

  it("reads cards and edges from their own maps", () => {
    expect(getLightLevel(LIGHT, "edges", "orders")).toBe(0);
  });
});

describe("toCardTint", () => {
  it("leaves a lit card its own colours", () => {
    expect(toCardTint(1)).toBe(0xffffff);
  });

  it("darkens a dim card without greying it out", () => {
    const { red, green, blue } = toChannels(toCardTint(0));

    expect(red).toBeLessThan(160);
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);
  });

  it("brightens every channel as the light rises", () => {
    const levels = [0, 0.25, 0.5, 0.75, 1].map((level) => toChannels(toCardTint(level)));

    levels.slice(1).forEach((channels, index) => {
      const previous = levels[index];
      expect(channels.red).toBeGreaterThan(previous?.red ?? 256);
      expect(channels.green).toBeGreaterThan(previous?.green ?? 256);
      expect(channels.blue).toBeGreaterThan(previous?.blue ?? 256);
    });
  });
});

describe("a card's words in the light", () => {
  it("go before the card does", () => {
    expect(toWordsLevel(0)).toBe(0);
    expect(toWordsLevel(0.5)).toBe(0);
    expect(toWordsLevel(1)).toBe(1);
  });

  it("come back as the light rises past half", () => {
    const levels = [0.5, 0.625, 0.75, 0.875, 1].map(toWordsLevel);

    levels.slice(1).forEach((level, index) => {
      expect(level).toBeGreaterThan(levels[index] ?? 1);
    });
  });
});

describe("an edge and what it carries under the light", () => {
  it("keeps the dim share at no light and all of it at full light", () => {
    expect(toEdgeOpacityShare(0)).toBeCloseTo(0.28);
    expect(toEdgeOpacityShare(1)).toBe(1);
  });

  it("rises in a straight line between the two", () => {
    expect(toEdgeOpacityShare(0.5)).toBeCloseTo(0.64);
  });
});
