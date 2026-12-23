import { expect, waitFor, within } from "storybook/test";

import { buildEdgeSelection, buildNodeSelection } from "@/board/store";
import { Canvas } from "@/components/canvas/canvas";

import { AFTER_THE_SOLVE, designScene, EDGE, NODE, seededDesign } from "./harness";
import {
  findCentre,
  importBrowserInput,
  movePointerWithAStop,
  waitUntilStill,
} from "./real-pointer";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The panel of a reading's dotted name, on the whole page, with the real pointer.
 *
 * The panel opens beside the inspector, level with its mark. The marks at the right end of the
 * status section stand about 300 px from the panel, and a person moves there slowly and stops to
 * read. The panel must stay open on that way. Base UI alone closes it when the pointer stops for
 * 40 ms, so `InfoPopover` waits while the pointer is in the box around the button and the panel.
 *
 * The steps need the trusted pointer of `vitest/browser`. A person who opens the story in
 * Storybook gets the page and no steps.
 */
const meta = {
  title: "Canvas/ReadingPanels",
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
    // With no ledger, the errors of the checkout have a cause, so its readings have marks.
    scene: designScene({
      nodes: seededDesign().nodes.map((node) =>
        node.id === NODE.records ? { ...node, replicas: 0 } : node,
      ),
    }),
  },
} satisfies Meta<typeof Canvas>;

export default meta;

type Story = StoryObj<typeof meta>;

interface FarMark {
  select: () => void;
  mark: RegExp;
  panel: string;
}

const selectTheCheckout = (): void => {
  window.interactionStore?.getState().setSelection(buildNodeSelection([NODE.orders]));
};

const selectTheCallToTheCheckout = (): void => {
  window.interactionStore?.getState().setSelection(buildEdgeSelection(EDGE.edgeToOrders));
};

/** Hovers a mark at the right end of the section, then goes slowly to the far side of its panel. */
const reachThePanel = async ({ select, mark, panel }: FarMark): Promise<void> => {
  const input = await importBrowserInput();
  if (!input) return;
  await input.page.viewport(1280, 800);
  const screen = within(document.body);
  await waitFor(
    () => {
      expect(document.querySelector(".board canvas")).not.toBeNull();
    },
    { timeout: 10_000 },
  );
  select();

  const [markButton] = await screen.findAllByRole("button", { name: mark }, AFTER_THE_SOLVE);
  if (!markButton) throw new Error(`the inspector should show a mark named ${mark.source}`);
  await waitUntilStill(markButton);
  await input.userEvent.hover(markButton);
  const dialog = await screen.findByRole("dialog", { name: panel });

  const markBox = markButton.getBoundingClientRect();
  const panelBox = dialog.getBoundingClientRect();
  // A point just inside the panel's near edge, on the far side of the mark's row.
  const target = { x: panelBox.x + panelBox.width - 24, y: panelBox.y + panelBox.height - 12 };
  await movePointerWithAStop(input, findCentre(markBox), target);
  expect(screen.getByRole("dialog", { name: panel })).toBeVisible();
};

export const SlowPointerToErrors: Story = {
  play: () =>
    reachThePanel({ select: selectTheCheckout, mark: /^Why Errors is /, panel: "Errors" }),
};

export const SlowPointerToFormula: Story = {
  play: () =>
    reachThePanel({
      select: selectTheCheckout,
      mark: /^Formula for utilisation/,
      panel: "Formula",
    }),
};

export const SlowPointerToErrorsOfACall: Story = {
  play: () =>
    reachThePanel({ select: selectTheCallToTheCheckout, mark: /^Why Errors is /, panel: "Errors" }),
};

export const SlowPointerToCallerWait: Story = {
  play: () =>
    reachThePanel({
      select: selectTheCallToTheCheckout,
      mark: /^Why Wait p99 is /,
      panel: "Caller wait p99",
    }),
};
