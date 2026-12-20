import { expect, test } from "@playwright/test";

import { DESIGN_FILES, emptyWorkspace, expectEmptyWorkspace, seedDesign } from "./workspace";

import type { Camera } from "@/board/projection";
import type { Page } from "@playwright/test";

/**
 * A request to reveal a subject brings it into view at the zoom the board had, and a link under
 * the pointer moves nothing. The board answers the request, because the camera needs its size.
 */
test.beforeEach(async ({ page }) => {
  await expectEmptyWorkspace(page);
  await seedDesign(page, DESIGN_FILES.checkoutSync);
});

test.afterEach(async ({ page }) => {
  await emptyWorkspace(page);
});

const readCamera = (page: Page): Promise<Camera> =>
  page.evaluate(() => {
    const camera = window.interactionStore?.getState().camera;
    if (!camera) throw new Error("the board should hold a camera");
    return camera;
  });

const sendCameraFarAway = (page: Page): Promise<void> =>
  page.evaluate(() => {
    window.interactionStore?.getState().setCamera({ focusX: 6000, focusY: 6000, zoom: 0.6 });
  });

const readSettledCamera = async (page: Page): Promise<Camera> => {
  await page.waitForTimeout(400);
  return readCamera(page);
};

test("a request to reveal a node centres it in what the inspector leaves, and keeps the zoom", async ({
  page,
}) => {
  await sendCameraFarAway(page);

  const { nodeX, inspectorWidth } = await page.evaluate(() => {
    const store = window.designStore?.getState();
    const node = store?.design.nodes.find((candidate) => candidate.label === "Orders");
    const position = node ? store?.design.layout?.[node.id] : undefined;
    const panel = document.querySelector<HTMLElement>('[data-slot="sidebar-container"]');
    if (!node || !position || !panel) throw new Error("the design should place Orders");
    window.interactionStore?.getState().requestReveal({ kind: "node", nodeId: node.id });
    return { nodeX: position.x, inspectorWidth: panel.offsetWidth };
  });

  const camera = await readSettledCamera(page);
  expect(inspectorWidth).toBeGreaterThan(0);
  expect(camera.zoom).toBe(0.6);
  expect(camera.focusX).toBeCloseTo(nodeX + inspectorWidth / (2 * camera.zoom), 6);
});

test("a request to reveal an edge moves the board once, and a second request moves nothing", async ({
  page,
}) => {
  await sendCameraFarAway(page);

  await page.evaluate(() => {
    const edge = window.designStore?.getState().design.edges[0];
    if (!edge) throw new Error("the design should hold an edge");
    window.interactionStore?.getState().requestReveal({ kind: "edge", edgeId: edge.id });
  });
  const first = await readSettledCamera(page);

  await page.evaluate(() => {
    const edge = window.designStore?.getState().design.edges[0];
    if (!edge) throw new Error("the design should hold an edge");
    window.interactionStore?.getState().requestReveal({ kind: "edge", edgeId: edge.id });
  });
  const second = await readSettledCamera(page);

  expect(first.zoom).toBe(0.6);
  expect(first.focusX).not.toBe(6000);
  expect(second).toEqual(first);
});

test("a linked subject moves nothing, and is not the hovered mark", async ({ page }) => {
  await sendCameraFarAway(page);
  const before = await readCamera(page);

  await page.evaluate(() => {
    const node = window.designStore?.getState().design.nodes[0];
    if (!node) throw new Error("the design should hold a node");
    window.interactionStore?.getState().setLinked({ kind: "node", nodeId: node.id });
  });

  const after = await readSettledCamera(page);
  expect(after).toEqual(before);
  expect(await page.evaluate(() => window.interactionStore?.getState().hovered)).toBeUndefined();
});
