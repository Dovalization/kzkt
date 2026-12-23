import { expect, waitFor, within } from "storybook/test";

import { buildEdgeSelection, buildNodeSelection } from "@/board/store";
import { Canvas } from "@/components/canvas/canvas";

import { buildCheckoutSyncScene } from "./checkout-sync";
import { AFTER_THE_SOLVE } from "./harness";
import {
  findCentre,
  importBrowserInput,
  movePointerWithAStop,
  pause,
  waitUntilStill,
} from "./real-pointer";

import type { BrowserInput, Point } from "./real-pointer";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The panel of a reading's dotted name, on the whole page, with the real pointer.
 *
 * The panel opens beside the inspector, level with its mark. The marks at the right end of the
 * status section stand about 300 px from the panel, and a person moves there slowly and stops to
 * read. The panel must stay open on that way. Base UI alone closes it when the pointer stops for
 * 40 ms, so `InfoPopover` waits while the pointer is in the box around the button and the panel.
 *
 * One panel stands open at a time. While one is kept by a press, a hover opens no other, and a
 * press or a keyboard focus on another button switches to that one.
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
    // With no provider, the errors of Payments have a cause, so its readings have marks.
    scene: buildCheckoutSyncScene({ provider: { replicas: 0 } }),
  },
} satisfies Meta<typeof Canvas>;

export default meta;

type Story = StoryObj<typeof meta>;

interface FarMark {
  select: () => void;
  mark: RegExp;
  panel: string;
}

const selectPayments = (): void => {
  window.interactionStore?.getState().setSelection(buildNodeSelection(["payments"]));
};

const selectTheCallToPayments = (): void => {
  window.interactionStore?.getState().setSelection(buildEdgeSelection("checkout-payments"));
};

const screen = within(document.body);

const STOP_MS = 300;

/** The page at the width of a laptop, with the board drawn and a subject selected. */
const openThePage = async (select: () => void): Promise<BrowserInput | undefined> => {
  const input = await importBrowserInput();
  if (!input) return undefined;
  await input.page.viewport(1280, 800);
  await waitFor(
    () => {
      expect(document.querySelector(".board canvas")).not.toBeNull();
    },
    { timeout: 10_000 },
  );
  select();
  return input;
};

/** The first mark of that name, once the solve has drawn it and the inspector has stopped moving. */
const findStillMark = async (mark: RegExp): Promise<HTMLElement> => {
  const [markButton] = await screen.findAllByRole("button", { name: mark }, AFTER_THE_SOLVE);
  if (!markButton) throw new Error(`the inspector should show a mark named ${mark.source}`);
  await waitUntilStill(markButton);
  return markButton;
};

/** Hovers a mark at the right end of the section, then goes slowly to the far side of its panel. */
const reachThePanel = async ({ select, mark, panel }: FarMark): Promise<void> => {
  const input = await openThePage(select);
  if (!input) return;
  const markButton = await findStillMark(mark);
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
  play: () => reachThePanel({ select: selectPayments, mark: /^Why Errors is /, panel: "Errors" }),
};

export const SlowPointerToFormula: Story = {
  play: () =>
    reachThePanel({
      select: selectPayments,
      mark: /^Formula for utilisation/,
      panel: "Formula",
    }),
};

export const SlowPointerToErrorsOfACall: Story = {
  play: () =>
    reachThePanel({ select: selectTheCallToPayments, mark: /^Why Errors is /, panel: "Errors" }),
};

export const SlowPointerToCallerWait: Story = {
  play: () =>
    reachThePanel({
      select: selectTheCallToPayments,
      mark: /^Why Wait p99 is /,
      panel: "Caller wait p99",
    }),
};

const selectTheCheckout = (): void => {
  window.interactionStore?.getState().setSelection(buildNodeSelection(["checkout"]));
};

const readSelectedNodes = (): string[] => [
  ...(window.interactionStore?.getState().selection.nodes ?? []),
];

/** The panel opens level with its mark, and the pointer reaches the link in it and selects. */
const reachTheLinkOfThePanel = async (reading: string): Promise<void> => {
  const input = await openThePage(selectPayments);
  if (!input) return;
  const markButton = await findStillMark(new RegExp(`^Why ${reading} is `));
  await input.userEvent.hover(markButton);
  const dialog = await screen.findByRole("dialog", { name: reading });

  const markCentre = findCentre(markButton.getBoundingClientRect());
  const panelBox = dialog.getBoundingClientRect();
  expect(markCentre.y).toBeGreaterThan(panelBox.top);
  expect(markCentre.y).toBeLessThan(panelBox.bottom);

  const [link] = within(dialog).getAllByRole("button", { name: "Payment provider" });
  if (!link) throw new Error("the panel should name the node that the errors come from");
  await input.userEvent.click(link);
  expect(readSelectedNodes()).toEqual(["provider"]);
};

export const ErrorsOpensLevelWithItsMark: Story = {
  play: () => reachTheLinkOfThePanel("Errors"),
};

export const P99OpensLevelWithItsMark: Story = {
  play: () => reachTheLinkOfThePanel("p99"),
};

/** On its way to the panel of Errors, the pointer rests on p99: the panel of p99 alone stands. */
export const RestOnP99OnTheWay: Story = {
  play: async () => {
    const input = await openThePage(selectPayments);
    if (!input) return;
    const errorsMark = await findStillMark(/^Why Errors is /);
    const p99Mark = await findStillMark(/^Why p99 is /);
    await input.userEvent.hover(errorsMark);
    await screen.findByRole("dialog", { name: "Errors" });

    await input.userEvent.hover(p99Mark);
    await pause(STOP_MS * 2);
    expect(screen.getByRole("dialog", { name: "p99" })).toBeVisible();
    expect(screen.queryByRole("dialog", { name: "Errors" })).toBeNull();
  },
};

/** While the panel of Errors is kept, a rest on p99 opens nothing, and a press on p99 switches. */
export const KeptPanelAndARestOnP99: Story = {
  play: async () => {
    const input = await openThePage(selectPayments);
    if (!input) return;
    const errorsMark = await findStillMark(/^Why Errors is /);
    const p99Mark = await findStillMark(/^Why p99 is /);
    await input.userEvent.hover(errorsMark);
    await screen.findByRole("dialog", { name: "Errors" });
    await input.userEvent.click(errorsMark);

    await input.userEvent.hover(p99Mark);
    await pause(STOP_MS * 2);
    expect(screen.queryByRole("dialog", { name: "p99" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Errors" })).toBeVisible();

    await input.userEvent.click(p99Mark);
    expect(await screen.findByRole("dialog", { name: "p99" })).toBeVisible();
    expect(screen.queryByRole("dialog", { name: "Errors" })).toBeNull();
  },
};

/** While the panel of Errors is kept, a rest on a row of Resilience opens nothing, and a focus switches. */
export const KeptPanelAndARestOnResilience: Story = {
  play: async () => {
    const input = await openThePage(selectPayments);
    if (!input) return;
    const errorsMark = await findStillMark(/^Why Errors is /);
    const growthRow = await findStillMark(/^If traffic grows/);
    await input.userEvent.hover(errorsMark);
    await screen.findByRole("dialog", { name: "Errors" });
    await input.userEvent.click(errorsMark);

    await input.userEvent.hover(growthRow);
    await pause(STOP_MS * 3);
    expect(isHealthPanelShown()).toBe(false);
    expect(screen.getByRole("dialog", { name: "Errors" })).toBeVisible();

    // A focus by script opens no tooltip: Base UI opens one on a keyboard focus only.
    growthRow.focus({ focusVisible: true } as FocusOptions);
    await waitFor(() => {
      expect(isHealthPanelShown()).toBe(true);
      expect(screen.queryByRole("dialog", { name: "Errors" })).toBeNull();
    });
  },
};

/** Shown as Playwright's `toBeVisible` reads it: on the page, with a box, and not hidden. */
const isHealthPanelShown = (): boolean => {
  const panel = document.querySelector("[data-slot=health-panel]");
  if (panel === null) return false;
  const box = panel.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(panel).visibility !== "hidden";
};

const findFirstSubjectLink = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('[data-slot="sidebar-container"] [data-slot="subject-link"]');

const INSPECTOR = '[data-slot="sidebar-container"]';

const isPointInBox = (point: Point, box: DOMRect | undefined): boolean =>
  box !== undefined &&
  point.x >= box.left &&
  point.x <= box.right &&
  point.y >= box.top &&
  point.y <= box.bottom;

/** A click on a link draws the next subject's link under the still pointer, and it lights nothing. */
export const ClickOnALinkLightsNoOther: Story = {
  play: async () => {
    const input = await openThePage(selectTheCheckout);
    if (!input) return;
    await waitFor(() => {
      expect(findFirstSubjectLink()?.textContent).toBe("Payments");
    }, AFTER_THE_SOLVE);
    const inspector = document.querySelector(INSPECTOR);
    if (!inspector) throw new Error("the page should show the inspector");
    await waitUntilStill(inspector);
    const link = findFirstSubjectLink();
    if (!link) throw new Error("the inspector should name Payments");
    const point = findCentre(link.getBoundingClientRect());

    const linkedSinceClick: string[] = [];
    window.interactionStore?.subscribe((state, previous) => {
      if (state.linked === previous.linked) return;
      if (state.linked?.kind === "node") linkedSinceClick.push(state.linked.nodeId);
    });
    await input.userEvent.click(link);
    await waitFor(() => {
      expect(findFirstSubjectLink()?.textContent).toBe("Payment provider");
    });
    await waitUntilStill(inspector);
    const newBox = findFirstSubjectLink()?.getBoundingClientRect();
    // Else the new link is not under the still pointer, and the story proves nothing.
    expect(isPointInBox(point, newBox)).toBe(true);
    await pause(500);
    expect(linkedSinceClick).not.toContain("provider");

    // A move of the pointer lights the link under it, as before.
    const movedPoint = { x: point.x + 3, y: point.y };
    await input.userEvent.hover(document.documentElement, { position: movedPoint, force: true });
    await waitFor(() => {
      expect(linkedSinceClick).toContain("provider");
    });
  },
};

/** A link that goes with its panel gives the focus to the name of the subject that it named. */
export const LinkGivesTheFocusToTheName: Story = {
  play: async () => {
    const input = await openThePage(selectTheCheckout);
    if (!input) return;
    const link = await waitFor(() => {
      const firstLink = findFirstSubjectLink();
      expect(firstLink?.textContent).toBe("Payments");
      return firstLink;
    }, AFTER_THE_SOLVE);
    if (!link) return;
    link.focus();
    await input.userEvent.keyboard("{Enter}");

    const header = document.querySelector(
      '[data-slot="sidebar-container"] section[aria-label="Payments, now"]',
    );
    if (!header) throw new Error("the inspector should show the header of Payments");
    await waitFor(() => {
      expect(within(header as HTMLElement).getByRole("button", { name: "Payments" })).toHaveFocus();
    });
  },
};
