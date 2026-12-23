import { expect, waitFor } from "storybook/test";

import { buildEdgeSelection, buildNodeSelection } from "@/board/store";
import { Canvas } from "@/components/canvas/canvas";

import { buildCheckoutSyncScene } from "./checkout-sync";
import { AFTER_THE_SOLVE } from "./harness";
import { type BrowserInput, importBrowserInput, pause, waitUntilStill } from "./real-pointer";

import type { Selection } from "@/board/store";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Tab alone goes through every control of the inspector, in order, and Shift+Tab comes back the
 * same way. A panel beside the inspector may take the focus between two controls, as a setting's
 * source does, and gives it to the next one. The keys are real presses, because the panels decide
 * where Tab goes and a simulated Tab does not meet their focus guards.
 *
 * A person who opens a story in Storybook gets the page and no steps.
 */
const meta = {
  title: "Canvas/InspectorTabOrder",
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
    scene: buildCheckoutSyncScene(),
  },
} satisfies Meta<typeof Canvas>;

export default meta;

type Story = StoryObj<typeof meta>;

type TabKey = "{Tab}" | "{Shift>}{Tab}{/Shift}";

const SETTLED_MS = 500;
const FEWEST_CONTROLS = 4;

const findInspector = (): HTMLElement => {
  const inspector = document.querySelector<HTMLElement>('[data-slot="sidebar-container"]');
  if (!inspector) throw new Error("the page should hold the inspector");
  return inspector;
};

/** The inspector's controls in the order of the page, which is the order that Tab should keep. */
const findControls = (): HTMLElement[] =>
  [...findInspector().querySelectorAll<HTMLElement>("*")].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(":disabled, [data-base-ui-focus-guard]") &&
      element.closest('[hidden], [inert], [aria-hidden="true"]') === null &&
      element.checkVisibility(),
  );

const describeControl = (control: HTMLElement): string => {
  const label = control.id === "" ? null : document.querySelector(`label[for="${control.id}"]`);
  const name =
    control.getAttribute("aria-label") ?? label?.textContent ?? control.textContent ?? "";
  return `${control.tagName.toLowerCase()} ${name.trim()}`;
};

/**
 * A control is known by its name: the card above the settings draws its buttons again when the solve
 * answers, and folds to one line when the inspector scrolls, so an element does not last a walk. A
 * node named after its component has two controls of that name.
 */
const readNames = (controls: readonly HTMLElement[]): string[] =>
  controls.map((control, index) => {
    const name = describeControl(control);
    const before = controls.slice(0, index).filter((other) => describeControl(other) === name);
    return before.length === 0 ? name : `${name} (${String(before.length + 1)})`;
  });

/** The name of the control that has the focus, or "panel" beside the inspector, or nothing outside. */
const readFocusedPlace = (): string | undefined => {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement)) return undefined;
  const controls = findControls();
  const index = controls.indexOf(focused);
  if (index >= 0) return readNames(controls)[index];
  const isInPanel = focused.closest("[data-side]") !== null && !findInspector().contains(focused);
  return isInPanel ? "panel" : undefined;
};

/** Presses the key until the focus leaves the inspector and its panels, and gives the controls met. */
const walk = async (
  input: BrowserInput,
  key: TabKey,
  pressesLeft: number,
  met: readonly string[] = [],
): Promise<string[]> => {
  if (pressesLeft === 0) throw new Error(`${key} did not leave the inspector`);
  const place = readFocusedPlace();
  if (place === undefined) return [...met];
  const focused = document.activeElement;
  await input.userEvent.keyboard(key);
  if (document.activeElement === focused) {
    throw new Error(`${key} does not move the focus from ${place}, after ${String(met.at(-1))}`);
  }
  return walk(input, key, pressesLeft - 1, place === "panel" ? met : [...met, place]);
};

/** The names once the solve and the blast radius have answered, and the card stops changing. */
const readSettledNames = async (): Promise<string[]> => {
  const before = readNames(findControls());
  await pause(SETTLED_MS);
  const after = readNames(findControls());
  const isWaiting = after.some((name) => name.includes("checking"));
  return !isWaiting && before.join("|") === after.join("|") ? after : readSettledNames();
};

const walkBothWays = async (selection: Selection): Promise<void> => {
  const input = await importBrowserInput();
  if (!input) return;
  await input.page.viewport(1280, 800);
  await waitFor(() => {
    expect(document.querySelector(".board canvas")).not.toBeNull();
  }, AFTER_THE_SOLVE);
  window.interactionStore?.getState().setSelection(selection);
  await waitFor(() => {
    expect(findControls().length).toBeGreaterThanOrEqual(FEWEST_CONTROLS);
  }, AFTER_THE_SOLVE);
  await waitUntilStill(findInspector());
  const names = await readSettledNames();

  findControls().at(0)?.focus();
  await expect(await walk(input, "{Tab}", names.length * 3)).toEqual(names);

  findControls().at(-1)?.focus();
  await expect(await walk(input, "{Shift>}{Tab}{/Shift}", names.length * 3)).toEqual(
    [...names].reverse(),
  );
};

export const Payments: Story = { play: () => walkBothWays(buildNodeSelection(["payments"])) };

export const CheckoutApi: Story = { play: () => walkBothWays(buildNodeSelection(["checkout"])) };

export const Shoppers: Story = { play: () => walkBothWays(buildNodeSelection(["client"])) };

export const ApiGateway: Story = { play: () => walkBothWays(buildNodeSelection(["gateway"])) };

export const Orders: Story = { play: () => walkBothWays(buildNodeSelection(["orders"])) };

export const CallFromCheckoutToOrders: Story = {
  play: () => walkBothWays(buildEdgeSelection("checkout-orders")),
};

export const CallFromPaymentsToTheProvider: Story = {
  play: () => walkBothWays(buildEdgeSelection("payments-provider")),
};
