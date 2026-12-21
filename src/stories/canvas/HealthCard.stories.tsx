import { expect, userEvent, waitFor, within } from "storybook/test";

import {
  CompactHealthCard,
  HealthCard,
  type HealthCellWords,
  WorkingSweep,
} from "@/components/canvas/inspector/health-card";
import { NodeHeader } from "@/components/canvas/inspector/node-header";
import { TEXT_TONE } from "@/shared/lib/colours";

import type { HeaderReading } from "@/components/canvas/inspector/node-readings";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The health card at the top of a node's inspector (ADR-053): the status, the headroom and what a
 * stop takes with it, one row each. The rows share their columns, so the figures end on one line.
 * Each row opens a hover panel on a hover or a keyboard focus. A working row shows a shape and no
 * loading words, and every row is one line high, so the card is one height in every state.
 */

const readings: HeaderReading[] = [
  { label: "Offered", value: "537 rps" },
  { label: "p99", value: "64ms" },
  { label: "Shed", value: "0.0%" },
];

const NOW: HealthCellWords = {
  kind: "now",
  label: "Healthy",
  status: "healthy",
  tone: "status-idle",
  figure: "22%",
  compactFigure: "22%",
  caption: "utilisation",
  name: "Healthy, 22% utilisation",
  detail: <p className="text-muted-foreground">Sheds above 90% utilisation.</p>,
};

const muted = (text: string) => <span className="text-muted-foreground-subtle">{text}</span>;
const toned = (text: string) => <span className={TEXT_TONE["status-shedding"]}>{text}</span>;

const SETTLED_HEADROOM: HealthCellWords = {
  kind: "headroom",
  label: "Headroom",
  tone: "status-shedding",
  figure: "4.25×",
  compactFigure: "4.25×",
  caption: "shed threshold reached",
  name: "Headroom 4.25×, shed threshold reached",
  detail: (
    <>
      <p className="text-muted-foreground">Holds at 4×, not at 4.25×</p>
      <p className="text-muted-foreground">2.3k rps reach it at 4.25×</p>
    </>
  ),
};

const TAKES_THREE: HealthCellWords = {
  kind: "dies",
  label: "If this dies",
  tone: "status-saturated",
  figure: <span className={TEXT_TONE["status-saturated"]}>3</span>,
  compactFigure: <span className={TEXT_TONE["status-saturated"]}>3</span>,
  caption: "nodes go down with it",
  name: "If this dies, 3 nodes go down with it",
  detail: <p className="text-muted-foreground">Checkout API, Load balancer, Shoppers</p>,
};

const BLAST_WORKING: HealthCellWords = {
  kind: "dies",
  label: "If this dies",
  tone: "status-idle",
  figure: <WorkingSweep size="full" />,
  isFigureWide: true,
  compactFigure: <WorkingSweep size="compact" />,
  caption: undefined,
  name: "If this dies: checking what breaks",
};

const HEADROOM_WORKING: HealthCellWords = {
  kind: "headroom",
  label: "Headroom",
  tone: "status-idle",
  figure: <WorkingSweep size="full" />,
  isFigureWide: true,
  compactFigure: <WorkingSweep size="compact" />,
  caption: undefined,
  name: "Headroom: Trying traffic up to 16×",
  announcement: "Updating headroom",
};

const meta = {
  title: "Canvas/Inspector/Health card",
  component: HealthCard,
  tags: ["autodocs"],
  args: { cells: [NOW, SETTLED_HEADROOM, TAKES_THREE] },
  render: ({ cells }) => (
    <div data-slot="sidebar-content" className="h-[30rem] w-(--inspector-width) overflow-auto">
      <NodeHeader
        title="Order ledger"
        subtitle="SQL store · Storage"
        card={<HealthCard cells={cells} />}
        compactCard={<CompactHealthCard cells={cells} />}
        readings={readings}
        compactReadings={readings}
      />
      <div className="h-[60rem]" />
    </div>
  ),
} satisfies Meta<typeof HealthCard>;

export default meta;

type Story = StoryObj<typeof meta>;

const cell = (canvasElement: HTMLElement, name: RegExp) =>
  within(canvasElement).getByRole("button", { name });

const rowsOf = (canvasElement: HTMLElement): HTMLElement[] =>
  Array.from(canvasElement.querySelectorAll<HTMLElement>("[data-slot=health-card] > *"));

const visibleText = (canvasElement: HTMLElement, text: string) =>
  within(canvasElement)
    .queryAllByText(text)
    .filter((element) => element.closest(".sr-only") === null);

/** The run ended: the first factor where it gives way, and the nodes a stop takes with it. */
export const Settled: Story = {
  play: async ({ canvasElement }) => {
    await expect(cell(canvasElement, /^Headroom 4\.25×/)).toHaveTextContent(
      "4.25×shed threshold reached",
    );
    await expect(cell(canvasElement, /^If this dies/)).toHaveTextContent("3nodes go down with it");

    // Three rows of 32 px, and the figures end on one line while the captions start on one line.
    const rows = rowsOf(canvasElement);
    await expect(rows).toHaveLength(3);
    for (const row of rows) await expect(row.getBoundingClientRect().height).toBe(32);
    const figureRights = ["22%", "4.25×", "3"].map((figure) => {
      // The box of a figure fills its column, so the text itself is what has to end on the line.
      const text = document.createRange();
      text.selectNodeContents(within(canvasElement).getByText(figure));
      return text.getBoundingClientRect().right;
    });
    await expect(new Set(figureRights.map(Math.round)).size).toBe(1);

    // A failure at a higher traffic is not here yet: the figure is as neutral as a quiet status's.
    const headroomColour = getComputedStyle(within(canvasElement).getByText("4.25×")).color;
    await expect(headroomColour).toBe(
      getComputedStyle(within(canvasElement).getByText("22%")).color,
    );
    const captionLefts = ["utilisation", "shed threshold reached", "nodes go down with it"].map(
      (caption) => within(canvasElement).getByText(caption).getBoundingClientRect().left,
    );
    await expect(new Set(captionLefts.map(Math.round)).size).toBe(1);
  },
};

/**
 * The longest caption, "concurrency limit reached", fits at 360 px beside "Healthy". Beside a wider
 * status word, Chromium on Linux can cut it with "…", and the row's name keeps the words.
 */
export const LongestCaption: Story = {
  args: {
    cells: [
      NOW,
      {
        ...SETTLED_HEADROOM,
        caption: "concurrency limit reached",
        name: "Headroom 4.25×, concurrency limit reached",
      },
      TAKES_THREE,
    ],
  },
  play: async ({ canvasElement }) => {
    const caption = within(canvasElement).getByText("concurrency limit reached");
    await expect(caption.scrollWidth).toBeLessThanOrEqual(caption.clientWidth);
  },
};

/** The rules that the stylesheet gives under `prefers-reduced-motion: reduce`, by selector. */
const reducedMotionRules = (): Map<string, CSSStyleDeclaration> => {
  const rules = new Map<string, CSSStyleDeclaration>();
  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSMediaRule)) continue;
      if (!rule.conditionText.includes("prefers-reduced-motion: reduce")) continue;
      for (const inner of Array.from(rule.cssRules)) {
        if (inner instanceof CSSStyleRule) rules.set(inner.selectorText, inner.style);
      }
    }
  }
  return rules;
};

/** After an edit: the sweep in both cells until the ladder settles and the blast radius answers. */
export const BothAtWork: Story = {
  args: { cells: [NOW, HEADROOM_WORKING, BLAST_WORKING] },
  play: async ({ canvasElement }) => {
    await expect(visibleText(canvasElement, "Trying traffic up to 16×")).toHaveLength(0);
    await expect(visibleText(canvasElement, "Checking what breaks")).toHaveLength(0);
    await expect(cell(canvasElement, /^Headroom: Trying traffic/)).toBeInTheDocument();

    const sweeps = canvasElement.querySelectorAll<HTMLElement>("[data-slot=working-sweep]");
    await expect(sweeps).toHaveLength(2);
    for (const sweep of Array.from(sweeps)) {
      // The track runs from the figure column to the end of the row, and the bar keeps a quarter.
      const track = sweep.getBoundingClientRect();
      const row = sweep.closest("button")?.getBoundingClientRect();
      await expect(Math.abs(track.right - (row?.right ?? 0))).toBeLessThan(0.5);
      const trackWidth = track.width;
      await expect(trackWidth).toBeGreaterThan(120);
      const barWidth = Number.parseFloat(getComputedStyle(sweep, "::after").width);
      await expect(Math.abs(barWidth - trackWidth / 4)).toBeLessThan(0.5);

      const shape = getComputedStyle(sweep);
      await expect(shape.animationName).toBe("working-sweep-in");
      await expect(shape.animationDuration).toBe("0.15s");
      const bar = getComputedStyle(sweep, "::after");
      await expect(bar.animationName).toBe("working-sweep");
      await expect(bar.animationDuration).toBe("1.4s");
    }

    // With reduced motion the bar stays still and dim. The fade is not motion, so it stays.
    const stillBar = reducedMotionRules().get(".working-sweep::after");
    await expect(stillBar?.animationName).toBe("none");
    await expect(stillBar?.opacity).toBe("0.45");
    await expect(reducedMotionRules().has(".working-sweep")).toBe(false);
  },
};

/**
 * Nothing gives way on the ladder, and a stop takes nothing else with it. No "0" shows, and the
 * figure "≥16×" fits its column.
 */
export const NothingBreaks: Story = {
  args: {
    cells: [
      NOW,
      {
        kind: "headroom",
        label: "Headroom",
        tone: "status-idle",
        figure: "≥16×",
        compactFigure: "≥16×",
        caption: "no failures",
        name: "Headroom at least 16×, no failures",
      },
      {
        kind: "dies",
        label: "If this dies",
        tone: "status-idle",
        figure: (
          <span className="truncate text-xs text-muted-foreground-subtle">
            Nothing else goes down
          </span>
        ),
        isFigureWide: true,
        compactFigure: muted("—"),
        caption: undefined,
        name: "If this dies, nothing else goes down",
      },
    ],
  },
  play: async ({ canvasElement }) => {
    await expect(cell(canvasElement, /^If this dies/).textContent).not.toMatch(/\b0\b/);

    const nothingElse = getComputedStyle(within(canvasElement).getByText("Nothing else goes down"));
    const caption = getComputedStyle(within(canvasElement).getByText("utilisation"));
    await expect(nothingElse.fontSize).toBe(caption.fontSize);
    await expect(nothingElse.color).toBe(caption.color);

    const figure = within(cell(canvasElement, /^Headroom/)).getByText("≥16×");
    await expect(figure.scrollWidth).toBeLessThanOrEqual(figure.clientWidth);
  },
};

/**
 * A node that gives way at today's traffic keeps the Headroom cell, with "≤1×" in the tone of its
 * status now. It is the one Headroom figure that takes a colour, because the failure is here.
 */
export const FailsToday: Story = {
  args: {
    cells: [
      {
        ...NOW,
        label: "Shedding",
        status: "shedding",
        tone: "status-shedding",
        figure: toned("93%"),
        compactFigure: toned("93%"),
        name: "Shedding, 93% utilisation",
      },
      {
        kind: "headroom",
        label: "Headroom",
        tone: "status-shedding",
        figure: toned("≤1×"),
        compactFigure: toned("≤1×"),
        caption: "shed threshold reached",
        name: "Headroom at most 1×, shed threshold reached",
      },
      TAKES_THREE,
    ],
  },
  play: async ({ canvasElement }) => {
    const figure = within(cell(canvasElement, /^Headroom at most 1×/)).getByText("≤1×");
    const nowFigure = within(cell(canvasElement, /^Shedding/)).getByText("93%");
    await expect(getComputedStyle(figure).color).toBe(getComputedStyle(nowFigure).color);
    await expect(figure.scrollWidth).toBeLessThanOrEqual(figure.clientWidth);
  },
};

/** A node with no capacity of its own to lose: the third cell has a muted dash. */
export const NoCapacityToLose: Story = {
  args: {
    cells: [
      NOW,
      SETTLED_HEADROOM,
      {
        kind: "dies",
        label: "If this dies",
        tone: "status-idle",
        figure: muted("—"),
        compactFigure: muted("—"),
        caption: undefined,
        name: "If this dies: not checked, it has no capacity of its own",
      },
    ],
  },
};

/** Past a short scroll the header turns compact, and the card becomes one row. */
export const Compact: Story = {
  play: async ({ canvasElement }) => {
    const scroller = canvasElement.querySelector<HTMLElement>("[data-slot=sidebar-content]");
    if (!scroller) throw new Error("the story should mount the scroller");
    scroller.scrollTop = 120;
    scroller.dispatchEvent(new Event("scroll"));

    await waitFor(() => expect(canvasElement.querySelector("[data-compact]")).not.toBeNull());
    // The status is its icon: the word is in the name and the panel, not on screen.
    await expect(cell(canvasElement, /^Healthy, 22%/)).toHaveTextContent(/^22%$/);
  },
};

/** The compact card at work: each sweep takes the room after its icon. */
export const CompactAtWork: Story = {
  args: { cells: [NOW, HEADROOM_WORKING, BLAST_WORKING] },
  play: async ({ canvasElement }) => {
    const scroller = canvasElement.querySelector<HTMLElement>("[data-slot=sidebar-content]");
    if (!scroller) throw new Error("the story should mount the scroller");
    scroller.scrollTop = 120;
    scroller.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(canvasElement.querySelector("[data-compact]")).not.toBeNull());

    const sweeps = canvasElement.querySelectorAll<HTMLElement>("[data-slot=working-sweep]");
    await expect(sweeps).toHaveLength(2);
    for (const sweep of Array.from(sweeps)) {
      const trackWidth = sweep.getBoundingClientRect().width;
      const figureWidth = sweep.parentElement?.getBoundingClientRect().width ?? 0;
      await expect(Math.abs(trackWidth - figureWidth)).toBeLessThan(0.5);
      await expect(trackWidth).toBeGreaterThan(34);
    }
  },
};

const openPanels = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-slot=tooltip-content]"));

/**
 * Every panel opens beside the card, on the board side, level with the top of the card. A move
 * from one row down to the next swaps the panel at once, and no panel covers a row.
 */
export const PanelsOpenBesideTheCard: Story = {
  render: ({ cells }) => (
    <div className="flex h-[30rem] justify-end">
      <div className="w-(--inspector-width)">
        <HealthCard cells={cells} />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const card = canvasElement.querySelector<HTMLElement>("[data-slot=health-card]");
    if (!card) throw new Error("the card should be on screen");
    const cardBox = card.getBoundingClientRect();
    const expectBesideTheCard = async (panel: HTMLElement) => {
      const panelBox = panel.getBoundingClientRect();
      await expect(panelBox.right).toBeLessThanOrEqual(cardBox.left);
      await expect(Math.abs(panelBox.top - cardBox.top)).toBeLessThan(1);
    };

    await userEvent.hover(cell(canvasElement, /^Healthy/));
    await waitFor(() => expect(openPanels()[0]).toHaveTextContent("Sheds above 90% utilisation."));
    await expectBesideTheCard(openPanels()[0] ?? card);

    await userEvent.hover(cell(canvasElement, /^Headroom 4\.25×/));
    await waitFor(() => {
      const panels = openPanels();
      expect(panels).toHaveLength(1);
      expect(panels[0]).toHaveTextContent("2.3k rps reach it at 4.25×");
    });
    await expectBesideTheCard(openPanels()[0] ?? card);
  },
};

/** A keyboard reaches each cell, and its panel opens on the focus. Escape closes it. */
export const PanelOnFocus: Story = {
  play: async ({ canvasElement }) => {
    const target = cell(canvasElement, /^Headroom 4\.25×/);
    while (document.activeElement !== target) await userEvent.tab();

    await waitFor(() =>
      expect(document.querySelector("[data-slot=tooltip-content]")).toHaveTextContent(
        "2.3k rps reach it at 4.25×",
      ),
    );

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(openPanels()).toHaveLength(0));
  },
};
