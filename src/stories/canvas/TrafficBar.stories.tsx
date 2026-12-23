import { expect, waitFor, within } from "storybook/test";

import { TrafficBar } from "@/components/canvas/traffic-bar";

import { AFTER_THE_SOLVE, canvasHarness, designScene, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The strip above the board: what the traffic is, and what the system is doing
 * about it.
 *
 * It sits above the canvas rather than below it because these are the frame you
 * read the picture THROUGH — the numbers arrive before the shape they describe
 * rather than after it.
 *
 * No props. It composes the traffic control and the findings summary, so what
 * it shows is entirely a function of the scene it is mounted in.
 */
const meta = {
  title: "Canvas/TrafficBar",
  component: TrafficBar,
  tags: ["autodocs"],
} satisfies Meta<typeof TrafficBar>;

export default meta;

type Story = StoryObj<typeof meta>;

/** A document at rest — a findings badge, because the corpus starter has one. */
export const Default: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
};

/** Turned up until it gives way, so the reading carries errors and the badge grows. */
export const UnderLoad: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
};

/**
 * Past the point where the system refuses requests, the latency has a population: the p99
 * beside it is of the traffic that the system is still answering. The share says how much
 * that is, so a p99 that falls while the errors climb reads as what it is.
 */
export const SaysWhatShareIsAnswered: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 16 })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // The traffic factor is applied by an effect, so the share arrives a render after the bar.
    await waitFor(
      () =>
        expect(canvasElement.querySelector('[data-reading="answered"]')).toHaveTextContent(
          /^of the \d+(\.\d)?% answered$/,
        ),
      AFTER_THE_SOLVE,
    );
    // The row keeps the shape it has below the floor: the p50, then the p99 with its share.
    await expect(canvas.getByText(/^p50/)).toBeVisible();
    await expect(canvas.getByText(/^p99/)).toHaveTextContent(
      /^p99 \S+ of the \d+(\.\d)?% answered$/,
    );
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
 * A scenario, where findings are withheld until submit — so the bar carries the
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
  await expect(bar).toHaveTextContent(/of the \d+(\.\d)?% answered/);
  await expect(bar).toHaveTextContent(/\d+(\.\d)?% errors/);
};

/** The width between the p99 and the words of the share, which should be one space and no more. */
const readSpaceBeforeShare = (answeredWords: HTMLElement): number => {
  const latency = answeredWords.previousSibling?.previousSibling;
  if (!latency) throw new Error("the share has no latency before it");

  const range = document.createRange();
  range.selectNodeContents(latency);
  return answeredWords.getBoundingClientRect().left - range.getBoundingClientRect().right;
};

const ONE_SPACE_MAX_PX = 12;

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
  const errorsFigure = errorsWord.parentElement;
  if (!errorsFigure) throw new Error("the word errors has no figure beside it");

  return {
    bar,
    columnGap: getComputedStyle(row).columnGap,
    slowestClass: readReading(canvasElement, "slowest-class"),
    answeredWords: readReading(canvasElement, "answered"),
    errorsWord,
    errorsFigure,
    readingsNote: canvas.getByText(/^The request class with the slowest p99 is \S/),
  };
};

/** At 1,500 px and wider the bar says everything, and the p99 and its share read as one phrase. */
export const AtFullWidth: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 16, className: "w-[1500px]" })],
  play: async ({ canvasElement }) => {
    await waitFor(
      () => expect(readBar(canvasElement).answeredWords).toBeVisible(),
      AFTER_THE_SOLVE,
    );
    const bar = readBar(canvasElement);

    await expectOnScreen(bar.slowestClass);
    await expectOnScreen(within(canvasElement).getByText(/^p50/));
    await expectOnScreen(bar.answeredWords);
    await expectOnScreen(bar.errorsWord);
    await expect(readSpaceBeforeShare(bar.answeredWords)).toBeLessThan(ONE_SPACE_MAX_PX);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.columnGap).toBe("16px");
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** The slowest class goes first, and the p50 and the p99 still read as on a calm row, with the share after the p99. */
export const WithoutTheSlowestClass: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 16, className: "w-[1350px]" })],
  play: async ({ canvasElement }) => {
    await waitFor(
      () => expect(readBar(canvasElement).answeredWords).toBeVisible(),
      AFTER_THE_SOLVE,
    );
    const bar = readBar(canvasElement);

    await expectGivenUpButAnnounced(bar.slowestClass);
    await expectOnScreen(within(canvasElement).getByText(/^p50/));
    await expectOnScreen(bar.answeredWords);
    await expectOnScreen(bar.errorsWord);
    await expect(readSpaceBeforeShare(bar.answeredWords)).toBeLessThan(ONE_SPACE_MAX_PX);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.readingsNote).toHaveTextContent(
      /The p50 and the p99 are of the \d+(\.\d)?% of the requests that are answered\.$/,
    );
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** Then the words of the share, which leaves the p50 and the p99. */
export const WithoutTheWordsOfTheShare: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 16, className: "w-[1180px]" })],
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(readBar(canvasElement).errorsWord).toBeVisible(), AFTER_THE_SOLVE);
    const bar = readBar(canvasElement);

    await expectGivenUpButAnnounced(bar.slowestClass);
    await expectGivenUpButAnnounced(bar.answeredWords);
    await expectOnScreen(within(canvasElement).getByText(/^p50/));
    await expectOnScreen(bar.errorsWord);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** Then the p50, which leaves the p99. */
export const WithoutTheP50: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 16, className: "w-[1020px]" })],
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(readBar(canvasElement).errorsWord).toBeVisible(), AFTER_THE_SOLVE);
    const bar = readBar(canvasElement);

    await expectGivenUpButAnnounced(bar.answeredWords);
    await expectGivenUpButAnnounced(within(canvasElement).getByText(/^p50/));
    await expectOnScreen(bar.errorsWord);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** Then the word errors, and the red share stays. */
export const WithoutTheWordErrors: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 16, className: "w-[880px]" })],
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(readBar(canvasElement).errorsFigure).toBeVisible(), AFTER_THE_SOLVE);
    const bar = readBar(canvasElement);

    await expectGivenUpButAnnounced(bar.answeredWords);
    await expectGivenUpButAnnounced(bar.errorsWord);
    await expectOnScreen(bar.errorsFigure);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.columnGap).toBe("16px");
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** Last the gap between the pieces, from 16 to 8 px. */
export const WithTheGapClosed: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 16, className: "w-[800px]" })],
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(readBar(canvasElement).errorsFigure).toBeVisible(), AFTER_THE_SOLVE);
    const bar = readBar(canvasElement);

    await expectGivenUpButAnnounced(bar.errorsWord);
    await expectEveryWordAnnounced(bar.bar);
    await expect(bar.columnGap).toBe("8px");
    await expect(bar.bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};

/** A calm row gives up its p50 at the same width, so it stays on one row down to 800 px too. */
export const CalmAtTheNarrowest: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 1, className: "w-[800px]" })],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bar = canvasElement.querySelector<HTMLElement>("header.traffic-bar");
    if (!bar) throw new Error("the story shows no traffic bar");

    await waitFor(() => expect(canvas.getByText(/^p50/)).toBeVisible());
    await expect(canvasElement.querySelector('[data-reading="answered"]')).toBeNull();
    await expectGivenUpButAnnounced(canvas.getByText(/^p50/));
    await expect(bar.getBoundingClientRect().height).toBeLessThan(ONE_ROW_MAX_HEIGHT_PX);
  },
};
