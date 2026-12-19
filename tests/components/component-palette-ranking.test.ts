import { describe, expect, it } from "vitest";

import { paletteFilter, rowValue } from "@/components/canvas/component-palette";
import { components } from "@/components/canvas/registry";

import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * A search for a product, or for one word of a product, lists a component that has it first.
 *
 * A product used to score a fixed 0.5 by substring, and cmdk gave a loose letter match on a name
 * up to 0.89. So "SQS" listed "SQL store" before "Message queue · Amazon SQS", and "db" listed the
 * key-value store before the NoSQL store. The queries are read from the registry, so a product
 * that a contributor adds is checked without a new test.
 */

const registeredComponents = [...components.values()];

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "");

const productQueries = [
  ...new Set(
    registeredComponents.flatMap((component) =>
      (component.products ?? []).flatMap((product) => [product.toLowerCase(), ...wordsOf(product)]),
    ),
  ),
].sort();

const holdsQuery = (component: ComponentDefinition, query: string): boolean => {
  const holdsProduct = (component.products ?? []).some(
    (product) => product.toLowerCase() === query || wordsOf(product).includes(query),
  );
  const holdsInName = wordsOf(component.title).includes(query);
  return holdsProduct || holdsInName;
};

const topRankedComponents = (query: string): ComponentDefinition[] => {
  const scored = registeredComponents.map((component) => ({
    component,
    score: paletteFilter(rowValue(component), query, component.products ?? []),
  }));
  const topScore = Math.max(...scored.map((row) => row.score));
  return scored.filter((row) => row.score === topScore).map((row) => row.component);
};

describe("the palette's ranking of a product name and of its words", () => {
  it("reads products from the registry", () => {
    expect(productQueries.length).toBeGreaterThan(100);
  });

  it.each(productQueries)("lists only components that hold %j at the top", (query) => {
    const topIds = topRankedComponents(query).map((component) => component.id);
    const holderIds = registeredComponents
      .filter((component) => holdsQuery(component, query))
      .map((component) => component.id);

    expect(topIds.length).toBeGreaterThan(0);
    expect(topIds.filter((id) => !holderIds.includes(id))).toEqual([]);
  });
});

describe("the palette's search by the old words for a category", () => {
  const matchedTitles = (query: string): string[] =>
    registeredComponents
      .filter(
        (component) => paletteFilter(rowValue(component), query, component.products ?? []) > 0,
      )
      .filter((component) => !holdsQuery(component, query))
      .map((component) => component.title);

  it.each(["traffic", "edge"])("still finds every Networking component by %j", (query) => {
    const networking = registeredComponents
      .filter((component) => component.category === "networking")
      .map((component) => component.title);

    expect(matchedTitles(query)).toEqual(expect.arrayContaining(networking));
  });

  it("still finds every Messaging component by async", () => {
    const messaging = registeredComponents
      .filter((component) => component.category === "messaging")
      .map((component) => component.title);

    expect(matchedTitles("async")).toEqual(expect.arrayContaining(messaging));
  });
});
