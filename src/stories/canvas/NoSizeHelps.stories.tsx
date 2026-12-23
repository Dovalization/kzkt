import { expect, waitFor, within } from "storybook/test";

import { Canvas } from "@/components/canvas/canvas";

import { AFTER_THE_SOLVE, designScene, EDGE } from "./harness";
import { openTheWholePage, waitUntilStill } from "./real-pointer";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * A warning whose fix is more replicas, where no number of them helps: a timeout is too short, so the
 * calls fail with capacity to spare. The dialog says so, and leads to the field that does help.
 *
 * The steps need the trusted keys of `vitest/browser`. A person who opens the story in Storybook gets
 * the page and no steps.
 */
const meta = {
  title: "Canvas/NoSizeHelps",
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

const SHORT_TIMEOUT_MS = 10;

const screen = within(document.body);

const shortenTheTimeout = (): void => {
  const patch = {
    timeoutMs: SHORT_TIMEOUT_MS,
    circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000 },
  };
  window.designStore
    ?.getState()
    .dispatch(
      { op: "patchEdge", edgeId: EDGE.ordersToLedger, patch },
      "a breaker and a timeout that is too short",
    );
};

export const LeadsToTheTimeout: Story = {
  play: async () => {
    const input = await openTheWholePage(() => undefined);
    if (!input) return;
    // The first solve is in, so the change below is one that a user makes on a live board.
    await screen.findAllByText("Retries with no timeout", undefined, AFTER_THE_SOLVE);
    shortenTheTimeout();

    const wrench = await screen.findByRole(
      "button",
      { name: /^Preview fix for breaker would be open/i },
      AFTER_THE_SOLVE,
    );
    wrench.focus();
    await input.userEvent.keyboard("{Enter}");
    await screen.findByText(
      /^More replicas of Order ledger do not help/,
      undefined,
      AFTER_THE_SOLVE,
    );
    await input.userEvent.click(screen.getByRole("button", { name: "Show timeout" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Fix: Breaker would be open" })).toBeNull();
    });
    const timeout = await screen.findByRole("spinbutton", { name: "Timeout" });
    await waitFor(() => {
      expect(timeout).toHaveFocus();
    });
    await waitUntilStill(timeout);
    const box = timeout.getBoundingClientRect();
    const scroller = timeout.closest("[data-slot=sidebar-content]")?.getBoundingClientRect();
    if (!scroller) throw new Error("the field should be in the inspector");
    await expect(box.top).toBeGreaterThanOrEqual(scroller.top);
    await expect(box.bottom).toBeLessThanOrEqual(scroller.bottom);
    await expect(timeout).toHaveValue(String(SHORT_TIMEOUT_MS));
  },
};
