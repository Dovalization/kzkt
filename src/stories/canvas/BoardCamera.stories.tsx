import { expect, userEvent, waitFor, within } from "storybook/test";

import { Canvas } from "@/components/canvas/canvas";

import { designScene, EDGE, NODE, seededDesign } from "./harness";
import { importBrowserInput } from "./real-pointer";

import type { Camera } from "@/board/projection";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What moves the camera of the board and what does not, on the whole page: the traffic strip that
 * covers its top, a request to reveal a subject, and a link under the pointer.
 */
const meta = {
  title: "Canvas/BoardCamera",
  component: Canvas,
  decorators: [
    (Story) => (
      <div className="h-[800px] w-[1280px]">
        <Story />
      </div>
    ),
  ],
  args: {
    account: <span>A</span>,
    scene: designScene(),
  },
} satisfies Meta<typeof Canvas>;

export default meta;

type Story = StoryObj<typeof meta>;

const STILL_MS = 300;

const openInteraction = () => {
  const interaction = window.interactionStore?.getState();
  if (!interaction) throw new Error("the page should hold an interaction store");
  return interaction;
};

const readCamera = (): Camera => openInteraction().camera;

/** The camera once two reads 0.3 s apart are the same. */
const readSettledCamera = async (): Promise<Camera> => {
  const before = readCamera();
  await new Promise((resolve) => {
    setTimeout(resolve, STILL_MS);
  });
  const after = readCamera();
  return JSON.stringify(before) === JSON.stringify(after) ? after : readSettledCamera();
};

/** A page as wide as the app is made for, with its board drawn and framed. */
const openBoard = async (canvasElement: HTMLElement) => {
  const input = await importBrowserInput();
  await input?.page.viewport(1280, 800);
  await waitFor(
    () => {
      expect(canvasElement.querySelector(".board canvas")).not.toBeNull();
    },
    { timeout: 10_000 },
  );
  await readSettledCamera();
  return within(canvasElement);
};

const FAR_AWAY: Camera = { focusX: 6000, focusY: 6000, zoom: 0.6 };

export const AFramedBoardMakesRoomForTheStrip: Story = {
  play: async ({ canvasElement }) => {
    const page = await openBoard(canvasElement);
    const framed = await readSettledCamera();

    await userEvent.click(page.getByRole("button", { name: /^Traffic, / }));
    await waitFor(() => {
      expect(readCamera().zoom).toBeLessThan(framed.zoom);
    });
    const underStrip = await readSettledCamera();

    await userEvent.click(page.getByRole("button", { name: "Close the traffic strip" }));
    await waitFor(() => {
      expect(readCamera().zoom).toBeGreaterThan(underStrip.zoom);
    });
  },
};

export const AMovedBoardStaysUnderTheStrip: Story = {
  play: async ({ canvasElement }) => {
    const page = await openBoard(canvasElement);
    const { camera, setCamera } = openInteraction();
    setCamera({ ...camera, focusX: camera.focusX + 120 });
    const moved = readCamera();

    await userEvent.click(page.getByRole("button", { name: /^Traffic, / }));
    await expect(await page.findByRole("region", { name: "Traffic" })).toBeVisible();

    await expect(await readSettledCamera()).toEqual(moved);
  },
};

/** The node comes to the centre of what the inspector leaves free, at the zoom the board had. */
export const RevealsANode: Story = {
  play: async ({ canvasElement }) => {
    await openBoard(canvasElement);
    openInteraction().setCamera(FAR_AWAY);
    const position = seededDesign().layout?.[NODE.orders];
    const inspector = canvasElement.querySelector<HTMLElement>('[data-slot="sidebar-container"]');
    if (!position || !inspector) throw new Error("the design should place the node");

    openInteraction().requestReveal({ kind: "node", nodeId: NODE.orders });
    await waitFor(() => {
      expect(readCamera().focusX).not.toBe(FAR_AWAY.focusX);
    });

    const camera = await readSettledCamera();
    await expect(inspector.offsetWidth).toBeGreaterThan(0);
    await expect(camera.zoom).toBe(FAR_AWAY.zoom);
    await expect(camera.focusX).toBeCloseTo(
      position.x + inspector.offsetWidth / (2 * camera.zoom),
      6,
    );
  },
};

export const RevealsAnEdgeOnce: Story = {
  play: async ({ canvasElement }) => {
    await openBoard(canvasElement);
    openInteraction().setCamera(FAR_AWAY);
    const reveal = () => {
      openInteraction().requestReveal({ kind: "edge", edgeId: EDGE.ordersToRecords });
    };

    reveal();
    await waitFor(() => {
      expect(readCamera().focusX).not.toBe(FAR_AWAY.focusX);
    });
    const first = await readSettledCamera();
    await expect(first.zoom).toBe(FAR_AWAY.zoom);

    reveal();
    await expect(await readSettledCamera()).toEqual(first);
  },
};

/** A link under the pointer lights its subject. It moves nothing, and is not the hovered mark. */
export const ALinkedSubjectMovesNothing: Story = {
  play: async ({ canvasElement }) => {
    await openBoard(canvasElement);
    openInteraction().setCamera(FAR_AWAY);

    openInteraction().setLinked({ kind: "node", nodeId: NODE.orders });

    await expect(await readSettledCamera()).toEqual(FAR_AWAY);
    await expect(openInteraction().hovered).toBeUndefined();
  },
};
