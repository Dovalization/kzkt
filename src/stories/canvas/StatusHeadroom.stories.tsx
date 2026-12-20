import { expect, waitFor, within } from "storybook/test";

import { NodeHeader } from "@/components/canvas/inspector/node-header";
import {
  StatusHeadroomFigure,
  StatusHeadroomRow,
} from "@/components/canvas/inspector/status-headroom";

import type { HeaderReading } from "@/components/canvas/inspector/node-readings";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ComponentProps } from "react";

/**
 * Headroom as a row of the status block, in the grid of the readings, and as a factor after the
 * status figure in the compact header (ADR-052). The two share the threshold note under them. The
 * reason shows only where it names a limit the note does not. While a run narrows the figure, the
 * range shimmers with the proof under it, and no old figure shows. With reduced motion it stays still.
 */
type StatusHeadroomRowProps = ComponentProps<typeof StatusHeadroomRow>;

const readings: HeaderReading[] = [
  { label: "Offered", value: "537 rps" },
  { label: "p99", value: "64ms" },
  { label: "Shed", value: "0.0%" },
];

const UPDATE_TIMEOUT_MS = 2000;

const meta = {
  title: "Canvas/Inspector/Status headroom",
  component: StatusHeadroomRow,
  tags: ["autodocs"],
  args: {
    range: { lowerFactor: 4, upperFactor: 4.25 },
    isRunning: false,
    settledReason: undefined,
    tone: "status-shedding",
  },
  render: (args: StatusHeadroomRowProps) => (
    <div data-slot="sidebar-content" className="h-[30rem] w-(--inspector-width) overflow-auto">
      <NodeHeader
        title="Order ledger"
        subtitle="SQL store · Storage"
        status={{ label: "Healthy", value: "22% utilisation", compactValue: "22%" }}
        notes={["Sheds above 90% utilisation, and saturates at 100%."]}
        readings={readings}
        compactReadings={readings}
        headroom={<StatusHeadroomRow {...args} />}
        compactHeadroom={<StatusHeadroomFigure {...args} />}
      />
      <div className="h-[60rem]" />
    </div>
  ),
} satisfies Meta<typeof StatusHeadroomRow>;

export default meta;

type Story = StoryObj<typeof meta>;

const scrollTheInspector = (canvasElement: HTMLElement, to: number): void => {
  const scroller = canvasElement.querySelector<HTMLElement>("[data-slot=sidebar-content]");
  if (!scroller) throw new Error("the story should mount the scroller");
  scroller.scrollTop = to;
};

const headroomRow = (canvasElement: HTMLElement) =>
  within(within(canvasElement).getByRole("group", { name: "Headroom" }));

/** The run ended: the first factor where it gives way, in the tone of the status it reaches. */
export const Settled: Story = {
  play: async ({ canvasElement }) => {
    await expect(headroomRow(canvasElement).getByText("Headroom")).toBeVisible();
    await expect(headroomRow(canvasElement).getByText("4.25×")).toBeVisible();
    await expect(within(canvasElement).getByText(/Sheds above 90%/)).toBeVisible();
  },
};

/** Held at 4×, failed at 6×: the range shimmers, and the proof is under it, right-aligned. */
export const Narrowing: Story = {
  args: { range: { lowerFactor: 4, upperFactor: 6 }, isRunning: true },
  play: async ({ canvasElement }) => {
    await expect(
      await headroomRow(canvasElement).findByText("between 4× and 6×", undefined, {
        timeout: UPDATE_TIMEOUT_MS,
      }),
    ).toBeVisible();
    await expect(headroomRow(canvasElement).getByText("Holds at 4×, not at 6×")).toBeVisible();
    await expect(headroomRow(canvasElement).queryByText("4.25×")).toBeNull();
  },
};

/** Nothing breaks up to the top of the ladder. */
export const PastSixteen: Story = {
  args: { range: { lowerFactor: 16, upperFactor: undefined }, tone: "status-idle" },
  play: async ({ canvasElement }) => {
    await expect(headroomRow(canvasElement).getByText("past 16×")).toBeVisible();
  },
};

/** The thread pool binds first: a limit the note does not name, so its reason stays. */
export const ThreadPoolFirst: Story = {
  args: { settledReason: "exhausts its thread pool · 43% utilisation" },
  play: async ({ canvasElement }) => {
    await expect(headroomRow(canvasElement).getByText("4.25×")).toBeVisible();
    await expect(
      headroomRow(canvasElement).getByText("exhausts its thread pool · 43% utilisation"),
    ).toBeVisible();
  },
};

/** Scrolled: the factor sits after the status figure, in its tone, and the three readings stay. */
export const Compact: Story = {
  play: async ({ canvasElement }) => {
    scrollTheInspector(canvasElement, 60);
    await waitFor(() => expect(within(canvasElement).queryByText("Headroom")).toBeNull());
    await expect(within(canvasElement).getByText("22%")).toBeVisible();
    await expect(within(canvasElement).getByText("4.25×")).toBeVisible();
    for (const label of ["Offered", "p99", "Shed"]) {
      await expect(within(canvasElement).getByText(label)).toBeVisible();
    }
  },
};

/** Scrolled while a run narrows it: the range shimmers in place, and no old factor shows. */
export const CompactNarrowing: Story = {
  args: { range: { lowerFactor: 4, upperFactor: 6 }, isRunning: true },
  play: async ({ canvasElement }) => {
    scrollTheInspector(canvasElement, 60);
    await waitFor(() => expect(within(canvasElement).queryByText("Offered")).toBeVisible());
    await expect(
      await within(canvasElement).findByText("between 4× and 6×", undefined, {
        timeout: UPDATE_TIMEOUT_MS,
      }),
    ).toBeVisible();
    await expect(within(canvasElement).queryByText("4.25×")).toBeNull();
  },
};
