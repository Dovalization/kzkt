import { STATUS_LABEL } from "kzkt/simulation/status-label";
import { expect, screen, within } from "storybook/test";

import { EDGE_STATUS_LABEL } from "@/components/canvas/inspector/status";
import { LegendPopover } from "@/components/canvas/legend-popover";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What the board's colours and marks mean, as the board's own answer to
 * "why is that node red".
 *
 * Pure — no stores, no solve. It reads the same `STATUS_COLOUR` map the canvas
 * paints from and the same `WeaveSwatch` the tracks use, so the legend cannot
 * describe an encoding the board does not have. That is the entire reason it is
 * a component rather than a paragraph in the docs.
 */
const meta = {
  title: "Canvas/LegendPopover",
  component: LegendPopover,
  tags: ["autodocs"],
} satisfies Meta<typeof LegendPopover>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

/**
 * Open, which is where the content is.
 *
 * The trigger holds the panel in local state with no prop to force it, so this
 * clicks it rather than passing `defaultOpen` — the same route a user takes.
 */
export const Open: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
  },
};

/**
 * A status row expanded in place.
 *
 * This used to be a hover tooltip opening a second floating panel beside the
 * one already open. It is a disclosure inside the popover now, so the sentence
 * arrives on the surface that was asked for it.
 */
export const StatusExplained: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Help" }));

    const poolExhausted = await screen.findByRole("button", { name: /thread pool full/i });
    await userEvent.click(poolExhausted);

    await expect(poolExhausted).toHaveAttribute("aria-expanded", "true");
    await expect(await screen.findByText(/refuses the requests that do not fit/i)).toBeVisible();
  },
};

/**
 * The legend calls a status what the rest of the app calls it.
 *
 * It did not until 2026-09-04: four of the six rows carried a private gloss
 * ("Keeping up", "Waiting", "Refusing new work", "Losing requests") that
 * appeared on no other surface, so a user who opened the legend to decode an
 * amber node was taught a word the node itself never uses.
 *
 * Asserted against `STATUS_LABEL` rather than against six literals, which is
 * what makes this a guard rather than a copy: renaming a status in one place
 * and not the other fails here instead of shipping two vocabularies again.
 */
export const SpeaksTheAppsVocabulary: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Help" }));

    // "Failing" names a node row and an edge row.
    for (const label of Object.values(STATUS_LABEL)) {
      const [row] = await screen.findAllByRole("button", { name: label });
      await expect(row).toBeVisible();
    }
  },
};

/**
 * Each colour a call can take on the board has a row under Edges, in the words its hover panel
 * uses. A healthy call is the "Moving" row, so it is left out here.
 */
export const NamesEveryCallStatus: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Help" }));

    const heading = await screen.findByRole("heading", { name: "Edges" });
    const section = heading.parentElement;
    if (section === null) throw new Error("the Edges heading has no section");
    const edges = within(section);

    const { healthy: _moving, ...troubled } = EDGE_STATUS_LABEL;
    for (const label of Object.values(troubled)) {
      await expect(edges.getByRole("button", { name: label })).toBeVisible();
    }

    await userEvent.click(
      edges.getByRole("button", { name: EDGE_STATUS_LABEL["storm-can-start"] }),
    );
    await expect(await edges.findByText(/it can last after the burst/i)).toBeVisible();
  },
};
