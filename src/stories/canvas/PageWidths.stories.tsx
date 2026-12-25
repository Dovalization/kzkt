import { expect, waitFor, within } from "storybook/test";

import { buildNodeSelection } from "@/board/store";
import { setNarrowScreenNoticeDismissed } from "@/components/canvas/board-preferences";
import { Canvas } from "@/components/canvas/canvas";
import { Toaster } from "@/components/ui/toast";

import { designScene, NODE } from "./harness";
import { type BrowserInput, importBrowserInput, pause } from "./real-pointer";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

const NOTICE_DUE_MS = 500;
const LONG_TITLE =
  "The checkout that retries itself down on a Friday evening, with everything that it calls and waits for";

/**
 * The whole page at the widths where it changes: the title that ends before the controls, the notice
 * below 1,024 px, and the button of the inspector below 768 px.
 *
 * The width is that of the window, which only `vitest/browser` can set. A person who opens a story in
 * Storybook gets the page and no steps.
 */
const meta = {
  title: "Canvas/PageWidths",
  component: Canvas,
  beforeEach: () => {
    setNarrowScreenNoticeDismissed(false);
  },
  decorators: [
    (Story) => (
      <div className="h-[800px]">
        <Story />
        <Toaster />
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

const page = within(document.body);

const setWidth = async (width: number): Promise<BrowserInput | undefined> => {
  const input = await importBrowserInput();
  await input?.page.viewport(width, 800);
  return input;
};

const waitForTheBoard = (canvasElement: HTMLElement): Promise<void> =>
  waitFor(
    () => {
      expect(canvasElement.querySelector(".board canvas")).not.toBeNull();
    },
    { timeout: 10_000 },
  );

const findNotice = (): HTMLElement | undefined =>
  page.queryAllByRole("dialog").find((each) => each.textContent?.includes("below 1,024 px"));

const findSheet = (): HTMLElement | undefined =>
  page.queryAllByRole("dialog").find((each) => !each.textContent?.includes("below 1,024 px"));

const findInspectorButton = (): HTMLElement | null =>
  page.queryByRole("button", { name: "Open the inspector" });

export const ALongTitleEndsBeforeTheControls: Story = {
  args: { scene: designScene({ title: LONG_TITLE }) },
  play: async ({ canvasElement }) => {
    if (!(await setWidth(1024))) return;
    await waitForTheBoard(canvasElement);
    const title = page.getByRole("button", { name: LONG_TITLE });
    const controls = canvasElement.querySelector("header [data-header-controls]");
    const words = title.querySelector(".truncate");
    if (!controls || !words) throw new Error("the header should hold its title and its controls");

    await waitFor(() => {
      const controlsBox = controls.getBoundingClientRect();
      expect(title.getBoundingClientRect().right).toBeLessThanOrEqual(controlsBox.left);
      expect(controlsBox.right).toBeLessThanOrEqual(1024);
    });
    await expect(words.scrollWidth).toBeGreaterThan(words.clientWidth);
    await expect(document.title).toBe(`${LONG_TITLE} · KZKT`);
  },
};

export const AtEachWidth: Story = {
  play: async ({ canvasElement }) => {
    if (!(await setWidth(1024))) return;
    await waitForTheBoard(canvasElement);
    await expect(findNotice()).toBeUndefined();
    await expect(findInspectorButton()).toBeNull();

    await setWidth(800);
    await waitFor(() => expect(findNotice()).toBeVisible());
    await expect(findInspectorButton()).toBeNull();

    await setWidth(390);
    await waitFor(() => expect(findInspectorButton()).toBeVisible());
    await expect(findNotice()).toBeVisible();
    await expect(findInspectorButton()).toHaveAttribute("aria-disabled", "true");
  },
};

/** Below 768 px the inspector is a sheet, and a selection alone does not open it. */
export const TheInspectorIsASheetOnAPhone: Story = {
  play: async ({ canvasElement }) => {
    const input = await setWidth(390);
    if (!input) return;
    await waitForTheBoard(canvasElement);
    window.interactionStore?.getState().setSelection(buildNodeSelection([NODE.orders]));
    await waitFor(() => expect(findInspectorButton()).toHaveAttribute("aria-disabled", "false"));
    await expect(findSheet()).toBeUndefined();

    await input.userEvent.click(page.getByRole("button", { name: "Open the inspector" }));
    await waitFor(() => expect(findSheet()).toBeVisible());
    await input.userEvent.keyboard("{Escape}");
    await waitFor(() => expect(findSheet()).toBeUndefined());
  },
};

/** The notice was closed in this browser before the page opened. */
export const AClosedNoticeStaysClosed: Story = {
  beforeEach: () => {
    setNarrowScreenNoticeDismissed(true);
  },
  play: async ({ canvasElement }) => {
    if (!(await setWidth(390))) return;
    await waitForTheBoard(canvasElement);
    await waitFor(() => expect(findInspectorButton()).toBeVisible());

    // The notice comes a frame after the page, so its absence means something only later.
    await pause(NOTICE_DUE_MS);
    await expect(findNotice()).toBeUndefined();
  },
};
