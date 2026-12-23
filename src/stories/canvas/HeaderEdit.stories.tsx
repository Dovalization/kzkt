import { expect, waitFor, within } from "storybook/test";

import { buildEdgeSelection, buildNodeSelection } from "@/board/store";
import { Canvas } from "@/components/canvas/canvas";

import { designScene, EDGE, NODE } from "./harness";
import { openTheWholePage, pause, waitUntilStill } from "./real-pointer";

import type { BrowserInput } from "./real-pointer";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * An edit in the inspector's header, on the whole page, with the real keys and wheel.
 *
 * Past a short scroll the header turns compact. A scroll in the middle of an edit used to change
 * its form, and the new field selected the whole text, so the next key replaced it, and an open
 * menu closed. The header now keeps its form while a field in it has the focus or a popup in it is
 * open.
 *
 * The steps need the trusted keys and wheel of `vitest/browser`. A person who opens the story in
 * Storybook gets the page and no steps.
 */
const meta = {
  title: "Canvas/HeaderEdit",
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

const INSPECTOR = '[data-slot="sidebar-container"]';

const selectTheCheckout = (): void => {
  window.interactionStore?.getState().setSelection(buildNodeSelection([NODE.orders]));
};

const selectTheCallToTheRecords = (): void => {
  window.interactionStore?.getState().setSelection(buildEdgeSelection(EDGE.ordersToRecords));
};

const findInspector = (): HTMLElement => {
  const inspector = document.querySelector<HTMLElement>(INSPECTOR);
  if (!inspector) throw new Error("the page should show the inspector");
  return inspector;
};

/** The page with the inspector open and still, and a record of each change of the header's form. */
const openTheInspector = async (
  select: () => void,
): Promise<{ input: BrowserInput; headerForms: string[] } | undefined> => {
  const input = await openTheWholePage(select);
  if (!input) return undefined;
  await waitFor(() => {
    expect(document.querySelector(`${INSPECTOR} section[aria-label]`)).not.toBeNull();
  });
  await waitUntilStill(findInspector());

  const headerForms: string[] = [];
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.target instanceof HTMLElement)
        headerForms.push(record.target.hasAttribute("data-compact") ? "compact" : "whole");
    }
  }).observe(findInspector(), { attributeFilter: ["data-compact"], subtree: true });
  return { input, headerForms };
};

/** A wheel over the settings, in the middle of an edit. */
const scrollTheInspector = async (input: BrowserInput): Promise<void> => {
  const content = findInspector().querySelector('[data-slot="sidebar-content"]');
  if (!content) throw new Error("the inspector should have a region that scrolls");
  await input.userEvent.wheel(content, { delta: { y: 400 } });
  await pause(500);
};

export const ANameTypedThroughAScroll: Story = {
  play: async () => {
    const opened = await openTheInspector(selectTheCheckout);
    if (!opened) return;
    const { input, headerForms } = opened;
    const inspector = within(findInspector());

    await input.userEvent.click(inspector.getByRole("button", { name: "Checkout API" }));
    const field = inspector.getByRole("textbox", { name: "Name" });
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    await input.userEvent.keyboard("{ArrowRight} for");
    await scrollTheInspector(input);
    await input.userEvent.keyboard(" orders");

    expect(inspector.getByRole("textbox", { name: "Name" })).toHaveValue("Checkout API for orders");
    expect(headerForms).toEqual([]);
  },
};

export const AnOwnerTypedThroughAScroll: Story = {
  play: async () => {
    const opened = await openTheInspector(selectTheCheckout);
    if (!opened) return;
    const { input, headerForms } = opened;
    const inspector = within(findInspector());

    await input.userEvent.click(inspector.getByRole("button", { name: "Add owner" }));
    await input.userEvent.keyboard("payments");
    await scrollTheInspector(input);
    await input.userEvent.keyboard("-team{Enter}");

    const owners = window.designStore
      ?.getState()
      .design.nodes.find((node) => node.id === NODE.orders)?.owners;
    expect(owners).toEqual(["payments-team"]);
    expect(headerForms).toEqual([]);
  },
};

export const ALabelTypedThroughAScroll: Story = {
  play: async () => {
    const opened = await openTheInspector(selectTheCallToTheRecords);
    if (!opened) return;
    const { input, headerForms } = opened;
    const inspector = within(findInspector());

    await input.userEvent.click(inspector.getByRole("button", { name: "fetch line items" }));
    const field = inspector.getByRole("textbox", { name: "Label" });
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    await input.userEvent.keyboard("{ArrowRight} and their");
    await scrollTheInspector(input);
    await input.userEvent.keyboard(" prices");

    expect(inspector.getByRole("textbox", { name: "Label" })).toHaveValue(
      "fetch line items and their prices",
    );
    expect(headerForms).toEqual([]);
  },
};

export const AnOpenMenuThroughAScroll: Story = {
  play: async () => {
    const opened = await openTheInspector(selectTheCheckout);
    if (!opened) return;
    const { input, headerForms } = opened;
    const inspector = within(findInspector());

    await input.userEvent.click(inspector.getByRole("button", { name: "More actions" }));
    const page = within(document.body);
    await page.findByRole("menu");
    await scrollTheInspector(input);

    expect(page.getByRole("menu")).toBeVisible();
    expect(headerForms).toEqual([]);
    // Axe reads the page once the story ends, and a menu that is closing fails it.
    await input.userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(page.queryByRole("menu")).toBeNull();
    });
  },
};
