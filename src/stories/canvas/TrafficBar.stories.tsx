import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { expect, waitFor, within } from "storybook/test";

import { TrafficBar } from "@/components/canvas/traffic-bar";

import { AFTER_THE_SOLVE, canvasHarness, designScene, scenarioScene } from "./harness";

import type { CanvasScene } from "@/app/scenes";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The strip above the board: what the traffic is, and what the system is doing
 * about it.
 *
 * It sits above the canvas rather than below it because these are the frame you
 * read the picture THROUGH — the numbers arrive before the shape they describe
 * rather than after it.
 *
 * No props. It composes the traffic control and the issues summary, so what
 * it shows is entirely a function of the scene it is mounted in.
 */
const meta = {
  title: "Canvas/TrafficBar",
  component: TrafficBar,
  tags: ["autodocs"],
} satisfies Meta<typeof TrafficBar>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A document at rest — an issues badge, because the corpus starter has one. */
export const Default: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
};

/** Turned up until it gives way, so the reading carries errors and the badge grows. */
export const UnderLoad: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
};

/**
 * Past the point where the system refuses requests, the latency has a population: the p50 and
 * the p99 are of the traffic that the system still answers. The note on the readings says how
 * much that is, and the bar keeps one shape.
 */
export const SaysWhatShareIsAnsweredInTheNote: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 16 })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // The traffic factor is applied by an effect, so the share arrives a render after the bar.
    await waitFor(
      () =>
        expect(
          canvas.getByText(/of the \d+(\.\d)?% of the requests that get a response\.$/),
        ).toBeInTheDocument(),
      AFTER_THE_SOLVE,
    );
    await expect(canvas.getByText(/^p99/)).toHaveTextContent(/^p99 ≈[\d.]+m?sabout [\d.]+m?s$/);
  },
};

/** And at rest the bar does not claim a share, and gives both latencies: nothing is refused. */
export const SaysNothingAtRest: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByText(/answered/)).toBeNull();
    await expect(within(canvasElement).getByText(/^p50/)).toBeVisible();
  },
};

/**
 * A scenario, where issues are withheld until submit — so the bar carries the
 * traffic control alone and says nothing about what it found.
 */
export const InAScenario: Story = {
  decorators: [canvasHarness({ scene: scenarioScene() })],
};

/**
 * A canvas with nothing wired up yet, where the honest answer to both figures
 * is that there is not one.
 *
 * Every metric here is a question about how the SERVED traffic fared, and
 * traffic that reaches nothing fares beautifully — so this read `p99 0.0ms ·
 * 0.0% errors` until 2026-09-04, an empty board reporting a perfect system.
 * The grading layer had already refused to grade it and said why; the header
 * had not been told. It uses the grading layer's own predicate now rather than
 * a second reading of it.
 */
export const NothingWiredUpYet: Story = {
  decorators: [canvasHarness({ scene: designScene({ edges: [] }) })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // Every readout, each by its own text: the two latency figures alone, the
    // p50 and the p99, and the error one, which carries its unit.
    await expect(canvas.getAllByText("—")).toHaveLength(3);
    await expect(canvas.getByText(/errors$/)).toBeVisible();
    // The figures it would otherwise have claimed.
    await expect(canvas.queryByText(/0\.0ms/)).toBeNull();
    await expect(canvas.queryByText("0.0%")).toBeNull();
  },
};

/** And the same bar on a design that DOES carry its traffic still reports. */
export const StillReportsWhenWired: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.queryByText("—")).toBeNull();
  },
};

/**
 * The bar gives up words as it narrows, in a fixed order, and keeps one row. The container query
 * answers to the width of the bar itself, so each story sets that width. What it gives up stays in
 * the note of the readings, and in the accessibility tree: a word that goes is `sr-only`, which
 * takes no room and is still read aloud.
 */
const ONE_ROW_MAX_HEIGHT_PX = 60;
/** A word on the screen takes room. A word that the bar gave up takes none, and is still there. */
const isOnScreen = (element: HTMLElement): boolean => element.getBoundingClientRect().width > 1;

const expectOnScreen = async (element: HTMLElement): Promise<void> => {
  await expect(element).toBeVisible();
  await expect(isOnScreen(element)).toBe(true);
};

const expectGivenUpButAnnounced = async (element: HTMLElement): Promise<void> => {
  await expect(element).toBeVisible();
  await expect(isOnScreen(element)).toBe(false);
};

/** What a screen reader gets from the bar, at any width: every word, whether it shows or not. */
const expectEveryWordAnnounced = async (bar: HTMLElement): Promise<void> => {
  await expect(bar).toHaveTextContent(/Slowest: \S/);
  await expect(bar).toHaveTextContent(/\d+(\.\d)?% errors/);
};

const readReading = (canvasElement: HTMLElement, name: string): HTMLElement => {
  const reading = canvasElement.querySelector<HTMLElement>(`[data-reading="${name}"]`);
  if (!reading) throw new Error(`the bar has no ${name}`);
  return reading;
};

const readBar = (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement);
  const bar = canvasElement.querySelector<HTMLElement>("header.traffic-bar");
  if (!bar) throw new Error("the story shows no traffic bar");
  const row = bar.firstElementChild;
  if (!row) throw new Error("the traffic bar has no row");

  const errorsWord = canvas.getByText(/errors$/);
  const errorsFigure = errorsWord.previousElementSibling as HTMLElement | null;
  if (!errorsFigure) throw new Error("the word errors has no figure beside it");

  return {
    bar,
    columnGap: getComputedStyle(row).columnGap,
    slowestClass: readReading(canvasElement, "slowest-class"),
    errorsWord,
    errorsFigure,
    readingsNote: canvas.getByText(/^The request with the slowest p99 is \S/),
  };
};

const waitForTheSolve = async (canvasElement: HTMLElement): Promise<void> => {
  await waitFor(() => expect(readBar(canvasElement).errorsFigure).toBeVisible(), AFTER_THE_SOLVE);
};

const loadedBar = (className: string) => [
  canvasHarness({ scene: designScene(), trafficFactor: 16, className }),
];

/** From 1,096 px the bar says everything. */
export const AtFullWidth: Story = {
  decorators: loadedBar("w-[1100px]"),
  play: async ({ canvasElement }) => {
    await waitForTheSolve(canvasElement);
    const bar = readBar(canvasElement);

    await expectOnScreen(bar.slowestClass);
    await expectOnScreen(within(canvasElement).getByText(/^p50/));
    await expectOnScreen(bar.errorsWord);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.columnGap).toBe("16px");
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** The slowest class goes first. */
export const WithoutTheSlowestClass: Story = {
  decorators: loadedBar("w-[1000px]"),
  play: async ({ canvasElement }) => {
    await waitForTheSolve(canvasElement);
    const bar = readBar(canvasElement);

    await expectGivenUpButAnnounced(bar.slowestClass);
    await expectOnScreen(within(canvasElement).getByText(/^p50/));
    await expectOnScreen(bar.errorsWord);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** Then the p50, which leaves the p99. */
export const WithoutTheP50: Story = {
  decorators: loadedBar("w-[850px]"),
  play: async ({ canvasElement }) => {
    await waitForTheSolve(canvasElement);
    const bar = readBar(canvasElement);

    await expectGivenUpButAnnounced(within(canvasElement).getByText(/^p50/));
    await expectOnScreen(bar.errorsWord);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/**
 * The widths where the bar gives up words or closes its gaps, as `traffic-bar.tsx` sets them. Just
 * above one, the bar is at its fullest for its width, so a face that draws wider wraps it there first.
 */
const THRESHOLD_WIDTHS_PX = [777, 818, 905, 1096];
const WIDTHS_PAST_A_THRESHOLD_PX = 8;

/** The widths, at each threshold and just above it, where the bar takes a second row. */
const findWrappedWidths = async (
  canvasElement: HTMLElement,
  thresholds: readonly number[],
): Promise<number[]> => {
  const bar = canvasElement.querySelector<HTMLElement>("header.traffic-bar");
  const holder = bar?.closest<HTMLElement>("[class*='w-[']");
  if (!bar || !holder) throw new Error("the story has no bar in a box of a set width");

  const wrapped: number[] = [];
  const widths = thresholds.flatMap((threshold) =>
    Array.from({ length: WIDTHS_PAST_A_THRESHOLD_PX + 1 }, (_, past) => threshold + past),
  );
  for (const width of widths) {
    holder.style.width = `${width}px`;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (bar.getBoundingClientRect().height >= ONE_ROW_MAX_HEIGHT_PX) wrapped.push(width);
  }
  return wrapped;
};

/** One row on both sides of each threshold, and at no width that a story names by chance. */
export const OneRowAtEachThreshold: Story = {
  decorators: loadedBar("w-[1100px]"),
  play: async ({ canvasElement }) => {
    await waitForTheSolve(canvasElement);
    await expect(await findWrappedWidths(canvasElement, THRESHOLD_WIDTHS_PX)).toEqual([]);
  },
};

/** A starter whose gateway tries its calls again after a short timeout. At 2×, they start a storm. */
const stormScene = (): CanvasScene => {
  const scenario = buildScenarioRegistry().get("region.split");
  if (!scenario) throw new Error("the corpus should carry `region.split`");
  const { scenarioId: _scenarioId, ...design } = buildScenarioStarterDesign(scenario);
  const edges = design.edges.map((edge) =>
    edge.id === "gateway-api" ? { ...edge, timeoutMs: 100, retry: { attempts: 3 } } : edge,
  );
  return {
    name: "design",
    design: { id: "story-design", design: { ...design, edges }, workload: scenario.workload },
  };
};
const stormBar = (className: string) => [
  canvasHarness({ scene: stormScene(), trafficFactor: 2, className }),
];

/** In a retry storm, the errors say so, and the note gives the errors before it. */
export const InARetryStorm: Story = {
  decorators: stormBar("w-[1300px]"),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const words = await canvas.findByText("in a retry storm", {}, AFTER_THE_SOLVE);
    await expectOnScreen(words);
    await expectOnScreen(readReading(canvasElement, "slowest-class"));

    const errors = words.closest<HTMLElement>("[tabindex]");
    if (!errors) throw new Error("the errors take no focus");
    errors.focus();
    await waitFor(
      () =>
        expect(document.querySelector("[data-slot=tooltip-content]")).toHaveTextContent(
          "Fewer than 1% before the storm starts",
        ),
      AFTER_THE_SOLVE,
    );
  },
};

/** At the narrowest supported width the storm keeps its words, on one row. */
export const InARetryStormAtTheNarrowestPage: Story = {
  decorators: stormBar("w-[1024px]"),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const words = await canvas.findByText("in a retry storm", {}, AFTER_THE_SOLVE);
    await expectOnScreen(words);
    await expectGivenUpButAnnounced(readReading(canvasElement, "slowest-class"));
  },
};

/** The widths where the bar gives up words in a retry storm, as `traffic-bar.tsx` sets them. */
const STORM_THRESHOLD_WIDTHS_PX = [777, 818, 917, 1004, 1195];

/** One row on both sides of each threshold, in a retry storm too. */
export const OneRowAtEachThresholdInAStorm: Story = {
  decorators: stormBar("w-[1300px]"),
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByText("in a retry storm", {}, AFTER_THE_SOLVE);
    await expect(await findWrappedWidths(canvasElement, STORM_THRESHOLD_WIDTHS_PX)).toEqual([]);
  },
};

/** Then the word errors, and the red share stays. */
export const WithoutTheWordErrors: Story = {
  decorators: loadedBar("w-[780px]"),
  play: async ({ canvasElement }) => {
    await waitForTheSolve(canvasElement);
    const bar = readBar(canvasElement);

    await expectGivenUpButAnnounced(bar.errorsWord);
    await expectOnScreen(bar.errorsFigure);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.columnGap).toBe("16px");
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** Last the gap between the pieces, from 16 to 8 px. */
export const WithTheGapClosed: Story = {
  decorators: loadedBar("w-[750px]"),
  play: async ({ canvasElement }) => {
    await waitForTheSolve(canvasElement);
    const bar = readBar(canvasElement);

    await expectGivenUpButAnnounced(bar.errorsWord);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.columnGap).toBe("8px");
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** A calm row gives up the same words at the same widths, so it stays on one row too. */
export const CalmAtTheNarrowest: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 1, className: "w-[750px]" })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bar = canvasElement.querySelector<HTMLElement>("header.traffic-bar");
    if (!bar) throw new Error("the story shows no traffic bar");

    await waitFor(() => expect(canvas.getByText(/^p50/)).toBeVisible());
    await expectGivenUpButAnnounced(canvas.getByText(/^p50/));
    await expect(bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};
