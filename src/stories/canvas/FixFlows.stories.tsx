import { expect, waitFor, within } from "storybook/test";

import { buildEdgeSelection } from "@/board/store";
import { Canvas } from "@/components/canvas/canvas";

import { AFTER_THE_SOLVE, designScene, EDGE } from "./harness";
import { findCentre, openTheWholePage, waitUntilStill } from "./real-pointer";

import type { BrowserInput, Point } from "./real-pointer";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The fix that a warning proposes, reached from the inspector, on the whole page with the real
 * pointer and keys.
 *
 * The starter retries a call with no timeout, so it has a warning with nothing broken by hand. The
 * issues in an edge's status open by a hover or a press, and the fix applies from there.
 *
 * The steps need the trusted pointer and keys of `vitest/browser`. A person who opens the story in
 * Storybook gets the page and no steps.
 */
const meta = {
  title: "Canvas/FixFlows",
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

const FINDING_TITLE = "Retries with no timeout";
const POINTER_STEPS = 25;

const screen = within(document.body);

const selectTheCallToTheLedger = (): void => {
  window.interactionStore?.getState().setSelection(buildEdgeSelection(EDGE.ordersToLedger));
};

const readEdges = (): string => JSON.stringify(window.designStore?.getState().design.edges);

/**
 * The pointer goes to the centre of an element in 25 steps, as a person's does, because a panel
 * that a hover opened closes when the pointer leaves it. Returns where the pointer is.
 */
const movePointerTo = async (
  input: BrowserInput,
  from: Point,
  target: HTMLElement,
): Promise<Point> => {
  await waitUntilStill(target);
  const to = findCentre(target.getBoundingClientRect());
  for (const step of Array.from({ length: POINTER_STEPS }, (_, index) => index + 1)) {
    const fraction = step / POINTER_STEPS;
    const position = {
      x: from.x + (to.x - from.x) * fraction,
      y: from.y + (to.y - from.y) * fraction,
    };
    await input.userEvent.hover(document.documentElement, { position, force: true });
  }
  return to;
};

/** The fix applies from the issues in an edge's status, which a hover or a press opened. */
const applyFromTheStatus = async (opening: "hover" | "press"): Promise<void> => {
  const input = await openTheWholePage(selectTheCallToTheLedger);
  if (!input) return;
  await screen.findAllByText(FINDING_TITLE, undefined, AFTER_THE_SOLVE);
  const edgesBefore = readEdges();

  const status = await waitFor(() => {
    const section = document.querySelector<HTMLElement>("[data-slot=status-section]");
    if (!section) throw new Error("the inspector should show the edge's status");
    return section;
  });
  const issuesButton = within(status).getByRole("button", { name: "1 issue" });
  const atIssues = await movePointerTo(input, { x: 640, y: 400 }, issuesButton);
  if (opening === "press") await input.userEvent.click(issuesButton);
  const issues = await screen.findByRole("dialog", { name: "Issues" });
  expect(within(issues).getByText("on 2 edges")).toBeVisible();

  const wrench = within(issues).getByRole("button", {
    name: /^Preview fix for retries with no timeout/i,
  });
  const atWrench = await movePointerTo(input, atIssues, wrench);
  await input.userEvent.click(wrench);
  const apply = await screen.findByRole("button", { name: /^Apply (fix|anyway)$/ });
  await movePointerTo(input, atWrench, apply);
  expect(screen.getByRole("dialog", { name: `Fix: ${FINDING_TITLE}` })).toBeVisible();
  await input.userEvent.click(apply);

  await waitFor(() => {
    expect(screen.queryAllByText(FINDING_TITLE)).toHaveLength(0);
  });
  expect(readEdges()).not.toBe(edgesBefore);
};

export const ApplyFromTheStatusByHover: Story = {
  play: () => applyFromTheStatus("hover"),
};

export const ApplyFromTheStatusByPress: Story = {
  play: () => applyFromTheStatus("press"),
};
