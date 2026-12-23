import { expect } from "@playwright/test";

import type { Page } from "@playwright/test";

/**
 * What a journey does on the board that the DOM does not hold: the board is drawn in Pixi, so a
 * node or an edge is selected through the dev build's stores on `window`, with the same
 * `setSelection` that a click on the canvas calls.
 */

/** Selects the node with this label, which opens it in the inspector. */
export const selectNode = (page: Page, label: string): Promise<void> =>
  page.evaluate((nodeLabel) => {
    const node = window.designStore
      ?.getState()
      .design.nodes.find((candidate) => candidate.label === nodeLabel);
    if (!node) throw new Error(`No node is labelled ${nodeLabel}`);
    window.interactionStore
      ?.getState()
      .setSelection({ nodes: new Set([node.id]), edges: new Set(), groups: new Set() });
  }, label);

/** Selects the edge with this id, which opens it in the inspector. */
export const selectEdge = (page: Page, edgeId: string): Promise<void> =>
  page.evaluate((id) => {
    window.interactionStore
      ?.getState()
      .setSelection({ nodes: new Set(), edges: new Set([id]), groups: new Set() });
  }, edgeId);

/** Opens the traffic strip from the chip in the traffic bar. */
export const openTrafficPanel = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: /^Traffic, / }).click();
  await expect(page.getByRole("region", { name: "Traffic" })).toBeVisible();
};

/** Opens the request classes popover of the open traffic strip, and returns it. */
export const openRequestClasses = async (page: Page) => {
  await page
    .getByRole("region", { name: "Traffic" })
    .getByRole("button", { name: /% reads/ })
    .click();
  const requestClasses = page.getByRole("dialog", { name: "Request classes" });
  await expect(requestClasses).toBeVisible();
  return requestClasses;
};

/** Opens the Details popover of the open traffic strip, and returns it. */
export const openTrafficDetails = async (page: Page) => {
  await page
    .getByRole("region", { name: "Traffic" })
    .getByRole("button", { name: "Details" })
    .click();
  const details = page.getByRole("dialog", { name: "Traffic details" });
  await expect(details).toBeVisible();
  return details;
};
