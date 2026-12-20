import { withRps } from "kzkt/simulation/workload";
import { expect, screen, waitFor, within } from "storybook/test";

import { TrafficControl } from "@/components/canvas/traffic-control";
import { TrafficStrip } from "@/components/canvas/traffic-strip";

import { canvasHarness, designScene, scenarioScene } from "./harness";

import type { CanvasScene } from "@/app/scenes";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The traffic multiplier, and the workload behind it, in the strip the chip opens.
 *
 * Worth two stories because the strip is a different thing in each. On a
 * document you own the mix is yours to edit; in a scenario it is PINNED — the
 * problem states the traffic, and letting a solver be graded against a workload
 * the solver's author chose would make the grade meaningless.
 *
 * The multiplier stays live in both, because turning traffic up is how you find
 * what gives way, and that is a question about the design rather than about the
 * problem.
 *
 * Note the workload is not part of the `Design` — it is a pinned input to
 * `solve()`, which is why moving this slider is not an undoable edit.
 */
const meta = {
  title: "Canvas/TrafficStrip",
  component: TrafficStrip,
  tags: ["autodocs"],
  render: () => (
    <>
      <TrafficControl />
      <TrafficStrip />
    </>
  ),
} satisfies Meta<typeof TrafficStrip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OnADocument: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });

    await expect(within(strip).getByRole("spinbutton", { name: "Base rate" })).toBeEnabled();
    await expect(within(strip).getByRole("slider", { name: "Traffic multiplier" })).toBeEnabled();
    await expect(within(strip).getByRole("button", { name: "Details" })).toBeVisible();
  },
};

/** Where the board's cell is narrow, the fields drop to a second row under the track. */
export const NarrowTwoRows: Story = {
  decorators: [
    canvasHarness({ scene: designScene() }),
    (Story) => (
      <div style={{ width: 1000 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    const track = within(strip).getByRole("slider", { name: "Traffic multiplier" });
    const baseRate = within(strip).getByRole("spinbutton", { name: "Base rate" });

    await expect(baseRate.getBoundingClientRect().top).toBeGreaterThan(
      track.getBoundingClientRect().bottom,
    );
  },
};

/** One row where the cell is wide: the fields sit beside the track. */
export const WideOneRow: Story = {
  decorators: [
    canvasHarness({ scene: designScene() }),
    (Story) => (
      <div style={{ width: 1500 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    const track = within(strip).getByRole("slider", { name: "Traffic multiplier" });
    const baseRate = within(strip).getByRole("spinbutton", { name: "Base rate" });

    await expect(baseRate.getBoundingClientRect().top).toBeLessThan(
      track.getBoundingClientRect().bottom,
    );
  },
};

/**
 * A laptop width below the one-row layout. Every control, the close button last, stays inside the
 * strip: at 1280 and 1366 px the one-row layout pushed the close button off the screen.
 */
export const LaptopWidthKeepsEveryControlInside: Story = {
  decorators: [
    canvasHarness({ scene: designScene() }),
    (Story) => (
      <div style={{ width: 1366 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    const close = within(strip).getByRole("button", { name: "Close the traffic strip" });

    await expect(close.getBoundingClientRect().right).toBeLessThanOrEqual(
      strip.getBoundingClientRect().right,
    );
  },
};

/** Escape closes it from the chip, which keeps the focus. */
export const EscapeClosesIt: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    await canvas.findByRole("region", { name: "Traffic" });
    await userEvent.keyboard("{Escape}");

    await expect(canvas.queryByRole("region", { name: "Traffic" })).toBeNull();
  },
};

export const PinnedByAScenario: Story = {
  decorators: [canvasHarness({ scene: scenarioScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });

    await expect(within(strip).getByRole("spinbutton", { name: "Base rate" })).toBeDisabled();
    await expect(within(strip).getByRole("slider", { name: "Traffic multiplier" })).toBeEnabled();
  },
};

/** Closed, which is how it sits in the traffic bar most of the time. */
export const Closed: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
};

const importedScene = (): CanvasScene => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("the story scene should be a design");

  const workload = scene.design.workload;
  if (!workload) throw new Error("the story scene should carry a workload");

  return {
    ...scene,
    design: {
      ...scene.design,
      workload: { ...workload, provenance: { rps: { source: "assumed" } } },
    },
  };
};

/** The starter at one request a second, where nothing gives way up to 16×. */
const quietScene = (): CanvasScene => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should give a design scene");
  const { workload } = scene.design;
  if (!workload) throw new Error("the story scene should carry a workload");

  return { ...scene, design: { ...scene.design, workload: withRps(workload, 1) } };
};

/**
 * A rate that an import chose.
 *
 * A manifest states no rate, so the import takes the highest rate at which
 * each node keeps up. The bar says so beside the figure, and the panel says
 * what to do. A typed rate removes the mark, and so does the word, which is a
 * menu that confirms the rate.
 */
export const AnAssumedRate: Story = {
  decorators: [canvasHarness({ scene: importedScene() })],
  play: async ({ canvas, userEvent }) => {
    const trigger = canvas.getByRole("button", { name: /^traffic,/i });
    await expect(trigger).toHaveTextContent("assumed");

    await userEvent.click(trigger);
  },
};

const LADDER_TIMEOUT_MS = 15_000;

type UserEvent = Parameters<NonNullable<Story["play"]>>[0]["userEvent"];

/** The question is asked in Details, and the popover is closed again so the track is in view. */
const askInDetails = async (strip: HTMLElement, userEvent: UserEvent): Promise<void> => {
  await userEvent.click(within(strip).getByRole("button", { name: /^Details/ }));
  const details = await screen.findByRole("dialog", { name: "Details" });
  await userEvent.click(within(details).getByRole("button", { name: "What breaks first?" }));
  await userEvent.keyboard("{Escape}");
};

/** Before anybody asks, the track shows its scale and no pin. */
export const NotAskedYet: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });

    await expect(within(strip).getByText("16×")).toBeVisible();
    await expect(within(strip).queryByRole("button", { name: "What breaks first?" })).toBeNull();
    await expect(within(strip).queryByRole("button", { name: /where / })).toBeNull();
  },
};

/** Two nodes give way at one multiple: one pin, one hit area, and both named in its label. */
export const PinsAtOneFactorShareAPin: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    await askInDetails(strip, userEvent);

    const pin = await within(strip).findByRole(
      "button",
      { name: /^4\.25×, where Order ledger .*; 4\.25×, where Checkout API / },
      { timeout: LADDER_TIMEOUT_MS },
    );
    await expect(pin).toBeVisible();
    await expect(within(strip).getAllByRole("button", { name: /where / })).toHaveLength(1);
  },
};

/** Nothing gives way up to the top of the track: a cap and no pin. */
export const NothingBreaksHoldsTo16: Story = {
  decorators: [canvasHarness({ scene: quietScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    await askInDetails(strip, userEvent);

    await expect(
      await within(strip).findByRole(
        "button",
        { name: "Holds to 16×" },
        { timeout: LADDER_TIMEOUT_MS },
      ),
    ).toBeVisible();
    await expect(within(strip).queryByRole("button", { name: /, where / })).toBeNull();
  },
};

/**
 * The widest the one-row layout gets is its narrowest width, 1440 px. The close button stays inside
 * the strip before the question is asked and after it is answered, with the pins on the track.
 */
export const OneRowAt1440KeepsTheCloseButtonInside: Story = {
  decorators: [
    canvasHarness({ scene: designScene() }),
    (Story) => (
      <div style={{ width: 1440 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    const close = within(strip).getByRole("button", { name: "Close the traffic strip" });
    const expectCloseInside = () =>
      expect(close.getBoundingClientRect().right).toBeLessThanOrEqual(
        strip.getBoundingClientRect().right,
      );

    await expectCloseInside();
    await askInDetails(strip, userEvent);
    await within(strip).findByRole("button", { name: /, where / }, { timeout: LADDER_TIMEOUT_MS });
    await expectCloseInside();
  },
};

const PIN_NAME = /^4\.25×, where Order ledger /;

/** The quick read: hovering a pin names the multiple and the nodes, in the tone of the first. */
export const APinShowsItsTagOnHover: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    await askInDetails(strip, userEvent);
    const pin = await within(strip).findByRole(
      "button",
      { name: PIN_NAME },
      { timeout: LADDER_TIMEOUT_MS },
    );

    await userEvent.hover(pin);

    await expect(await screen.findByText("4.25× · Order ledger, Checkout API")).toBeVisible();
  },
};

/** The same tag shows for a keyboard user who reaches the pin. */
export const APinShowsItsTagOnFocus: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    await askInDetails(strip, userEvent);
    const pin = await within(strip).findByRole(
      "button",
      { name: PIN_NAME },
      { timeout: LADDER_TIMEOUT_MS },
    );

    pin.focus();

    await expect(await screen.findByText("4.25× · Order ledger, Checkout API")).toBeVisible();
  },
};

/**
 * A press opens the panel of the pin: each node of the run with why it gives way, and one button
 * that takes the slider to the first multiple. Escape closes it and the focus goes back to the pin.
 */
export const APressOpensThePanelOfThePin: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    await askInDetails(strip, userEvent);
    const pin = await within(strip).findByRole(
      "button",
      { name: PIN_NAME },
      { timeout: LADDER_TIMEOUT_MS },
    );

    await userEvent.click(pin);
    const panel = await screen.findByRole("dialog", { name: /^Where it gives way, 4\.25×/ });
    await expect(within(panel).getByText("Order ledger")).toBeVisible();
    await expect(within(panel).getByText("Checkout API")).toBeVisible();
    await expect(within(panel).getByText(/starts shedding above/)).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /^Where it gives way/ })).toBeNull(),
    );
    await expect(pin).toHaveFocus();

    await userEvent.click(pin);
    await userEvent.click(await screen.findByRole("button", { name: "Move the slider to 4.25×" }));
    await expect(within(strip).getByRole("slider", { name: "Traffic multiplier" })).toHaveValue(
      "4.25",
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /^Where it gives way/ })).toBeNull(),
    );
  },
};
