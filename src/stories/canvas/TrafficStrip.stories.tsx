import { withRps } from "kzkt/simulation/workload";
import { expect, fireEvent, screen, waitFor, within } from "storybook/test";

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

const LADDER_TIMEOUT_MS = 15_000;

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

/**
 * The centre of the thumb moves between half a thumb from each end of the track, and each number
 * and each pin stands on that path.
 */
export const MarksOnTheThumbPath: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    const track = within(strip).getByRole("slider", { name: "Traffic multiplier" });
    const getThumbCentre = (factor: number): number => {
      const bounds = track.getBoundingClientRect();
      const thumbWidth = parseFloat(getComputedStyle(track).getPropertyValue("--thumb")) * 16;
      return bounds.left + thumbWidth / 2 + (factor / 16) * (bounds.width - thumbWidth);
    };
    const getCentre = (element: Element): number => {
      const bounds = element.getBoundingClientRect();
      return bounds.left + bounds.width / 2;
    };

    for (const [text, factor] of [
      ["0", 0],
      ["1×", 1],
      ["4×", 4],
      ["16×", 16],
    ] as const) {
      const number = within(strip).getByText(text, { exact: true });
      await expect(Math.abs(getCentre(number) - getThumbCentre(factor))).toBeLessThanOrEqual(1);
    }

    const pin = await within(strip).findByRole(
      "button",
      { name: /^[\d.]+×, where / },
      { timeout: LADDER_TIMEOUT_MS },
    );
    const pinFactor = parseFloat(pin.getAttribute("aria-label") ?? "");
    const mark = pin.querySelector("span[aria-hidden] > span:last-child");
    if (!mark) throw new Error("a pin should draw a mark");
    await expect(Math.abs(getCentre(mark) - getThumbCentre(pinFactor))).toBeLessThanOrEqual(1);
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
    await expect(trigger).toHaveTextContent("inferred");

    await userEvent.click(trigger);
  },
};

/** Each class is named beside its figures, and the figure over the list of nodes is not said twice. */
export const DetailsNameEachClass: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    await userEvent.click(await canvas.findByRole("button", { name: "Details" }));
    const details = within(canvasElement.ownerDocument.body);

    // Only a browser lays a table out: a name with no width is in the document and not on screen.
    const names = await details.findAllByRole("rowheader");
    await expect(names.length).toBeGreaterThan(1);
    for (const name of names) {
      await expect(name.getBoundingClientRect().width).toBeGreaterThan(40);
    }

    // The line stands under the heading while the ladder runs, and only for a screen reader after.
    await details.findByRole("button", { name: /no limit up to/ }, { timeout: LADDER_TIMEOUT_MS });
    const line = details.getByRole("dialog").querySelector("[aria-live=polite]");
    await waitFor(() => expect(line?.getBoundingClientRect().width).toBeLessThanOrEqual(1), {
      timeout: LADDER_TIMEOUT_MS,
    });
  },
};

/** Two nodes give way at one multiple: one pin, one hit area, and both named in its label. */
export const PinsAtOneFactorShareAPin: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });

    const pin = await within(strip).findByRole(
      "button",
      { name: /^4\.25×, where Order ledger .*; 4\.25×, where Checkout API / },
      { timeout: LADDER_TIMEOUT_MS },
    );
    await expect(pin).toBeVisible();
    await expect(within(strip).getAllByRole("button", { name: /where / })).toHaveLength(1);
  },
};

/** Nothing gives way up to the top of the track: a cap that says so, and no pin. */
export const NothingBreaksHeadroomPast16: Story = {
  decorators: [canvasHarness({ scene: quietScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });

    await expect(
      await within(strip).findByRole(
        "button",
        { name: "If traffic grows: no limit up to 16×" },
        { timeout: LADDER_TIMEOUT_MS },
      ),
    ).toBeVisible();
    await expect(within(strip).queryByRole("button", { name: /, where / })).toBeNull();
  },
};

/** A colour as CSS computes it, `rgb()` or `color(srgb …)`, in bytes. */
const toBytes = (colour: string): number[] => {
  const numbers = (colour.match(/[\d.]+/g) ?? []).map(Number);
  return colour.startsWith("color(")
    ? numbers.slice(0, 3).map((share) => Math.round(share * 255))
    : numbers.slice(0, 3);
};

/**
 * The rail is blue up to the thumb while the traffic holds, and up to the first break past it. The
 * thumb is blue below the break, and from the break on it has the colour of the rail past it. Both
 * are CSS over the thumb's share and the break's, so only a browser can measure them.
 */
export const TheRailIsBlueUpToTheBreak: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    const track = within(strip).getByRole("slider", { name: "Traffic multiplier" });
    const getThumbCentre = (factor: number): number => {
      const bounds = track.getBoundingClientRect();
      const thumbWidth = parseFloat(getComputedStyle(track).getPropertyValue("--thumb")) * 16;
      return bounds.left + thumbWidth / 2 + (factor / 16) * (bounds.width - thumbWidth);
    };
    await within(strip).findByRole(
      "button",
      { name: /^4\.25×, where / },
      { timeout: LADDER_TIMEOUT_MS },
    );
    const [blue, past] = [...(track.previousElementSibling?.querySelectorAll("span span") ?? [])];
    if (!blue || !past)
      throw new Error("the rail should draw a blue part and a part past the break");
    const getThumbColour = () =>
      toBytes(getComputedStyle(track).getPropertyValue("--thumb-colour"));
    const getColour = (element: Element) => toBytes(getComputedStyle(element).backgroundColor);
    const moveTo = (factor: number) => {
      fireEvent.change(track, { target: { value: String(factor) } });
    };

    await expect(
      Math.abs(blue.getBoundingClientRect().right - getThumbCentre(1)),
    ).toBeLessThanOrEqual(1);
    await expect(getThumbColour()).toEqual(getColour(blue));

    moveTo(4.25);
    await waitFor(() => expect(getThumbColour()).toEqual(getColour(past)));
    await expect(getThumbColour()).not.toEqual(getColour(blue));

    moveTo(8);
    await waitFor(() =>
      expect(
        Math.abs(blue.getBoundingClientRect().right - getThumbCentre(4.25)),
      ).toBeLessThanOrEqual(1),
    );
    await waitFor(() => expect(getThumbColour()).toEqual(getColour(past)));

    moveTo(1);
    await waitFor(() => expect(getThumbColour()).toEqual(getColour(blue)));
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
    await within(strip).findByRole("button", { name: /, where / }, { timeout: LADDER_TIMEOUT_MS });
    await expectCloseInside();
  },
};

const PIN_NAME = /^4\.25×, where Order ledger /;

/** The tag is the factor, then each node with its icon, so its words stand in several elements. */
const expectPinTag = async () => {
  const tag = await waitFor(() => {
    const shown = document.querySelector('[data-slot="tooltip-content"]');
    if (!shown) throw new Error("No tag is open");
    return shown;
  });

  await expect(tag).toBeVisible();
  await expect(tag).toHaveTextContent("4.25×Order ledgerCheckout API");
};

/** The quick read: hovering a pin names the multiple and the nodes, in the tone of the first. */
export const APinShowsItsTagOnHover: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    const pin = await within(strip).findByRole(
      "button",
      { name: PIN_NAME },
      { timeout: LADDER_TIMEOUT_MS },
    );

    await userEvent.hover(pin);

    await expectPinTag();
  },
};

/** The same tag shows for a keyboard user who reaches the pin. */
export const APinShowsItsTagOnFocus: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^traffic,/i }));
    const strip = await canvas.findByRole("region", { name: "Traffic" });
    const pin = await within(strip).findByRole(
      "button",
      { name: PIN_NAME },
      { timeout: LADDER_TIMEOUT_MS },
    );

    pin.focus();

    await expectPinTag();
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
    const pin = await within(strip).findByRole(
      "button",
      { name: PIN_NAME },
      { timeout: LADDER_TIMEOUT_MS },
    );

    await userEvent.click(pin);
    const panel = await screen.findByRole("dialog", { name: /^If traffic grows: 4\.25×/ });
    await expect(within(panel).getByText("Order ledger")).toBeVisible();
    await expect(within(panel).getByText("Checkout API")).toBeVisible();
    await expect(within(panel).getByText("Bottlenecks")).toBeVisible();
    await expect(within(panel).getByText(/^refuses above/)).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /^If traffic grows/ })).toBeNull(),
    );
    await expect(pin).toHaveFocus();

    await userEvent.click(pin);
    await userEvent.click(await screen.findByRole("button", { name: "Move the slider to 4.25×" }));
    await expect(within(strip).getByRole("slider", { name: "Traffic multiplier" })).toHaveValue(
      "4.25",
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /^If traffic grows/ })).toBeNull(),
    );
  },
};
