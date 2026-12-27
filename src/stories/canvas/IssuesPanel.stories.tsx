import { expect, screen, waitFor, within } from "storybook/test";

import { IssuesPanel } from "@/components/canvas/issues-panel";

import { AFTER_THE_SOLVE, canvasHarness, designScene, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What the rules noticed, one line for each issue.
 *
 * It takes no props — every row below comes from a real `solve()`
 * over the corpus scene, graded by the real rule corpus, so the interesting
 * axis is the SCENE and the traffic rather than an argument. The same component
 * renders one row, several, or a sentence saying there is nothing.
 *
 * The panel is as wide as the board, which is the whole reason Phase 18 exists:
 * a row is one line here and was three or four in the 384px popover this
 * replaced. Phase 18.
 */
const meta = {
  title: "Canvas/IssuesPanel",
  component: IssuesPanel,
  tags: ["autodocs"],
} satisfies Meta<typeof IssuesPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * One issue on two calls, listed once — `checkout.fan-out` retries two calls with no timeout, so
 * a freshly seeded board already has something to say. The row says "2 calls", and opens to name
 * both.
 *
 * A link to an edge wears the edge mark before its two ends.
 */
export const OneFindingTwoSubjects: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, canvasElement, userEvent }) => {
    // Each link to an edge holds one arrow, the edge's mark, and no mark for its ends.
    await userEvent.click(await canvas.findByRole("button", { name: /^2 calls:/ }));
    const arrows = [...canvasElement.querySelectorAll("svg.lucide-arrow-right")];

    await expect(arrows).toHaveLength(2);
    arrows.forEach((arrow) => {
      const link = arrow.closest("[data-slot='subject-link']");
      expect(link?.querySelectorAll("svg")).toHaveLength(2);
      expect(link?.querySelector("svg.lucide-kzkt-edge")).not.toBeNull();
    });
    await expect(canvas.getAllByText("Retries with no timeout")).toHaveLength(1);
  },
};

/**
 * Turned up until the design gives way, so findings land on several subjects.
 *
 * The errors come first, and each issue names its node, or says how many it is on.
 */
export const SeveralIssues: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
};

/**
 * A finding whose rule ships no `fix`.
 *
 * Four rules in the corpus carry only a sentence, and `cache.on-write-path` is
 * one — the row is the same shape as every other, which is the property that
 * made leading with the diagnosis rather than the repair the right call.
 */
export const WithoutAFix: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 4 })],
};

/**
 * Withheld, and it says so rather than claiming the design is clean.
 *
 * **The two empty states are the point.** A scenario's findings are held back
 * until submit, and the gate hands this panel the same `[]` a clean design
 * produces — so for a while it answered both with "no rule fired against this
 * design", to users looking at a store above 300%. That reads as evidence the
 * ruleset is weak, in the one place the exercise is teaching the opposite.
 *
 * These two stories exist so the panel can never quietly go back to one
 * sentence: they assert the SAME component says different things about the same
 * empty list.
 */
export const Withheld: Story = {
  decorators: [canvasHarness({ scene: scenarioScene(), trafficFactor: 12 })],
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/issues are hidden in a scenario/i)).toBeVisible();
    await expect(canvas.queryByText(/no rule fired/i)).toBeNull();
  },
};

/**
 * Genuinely nothing, on a draft with nothing to say about it.
 *
 * The popover this replaced returned `null` here; a tab that vanishes is a tab
 * you cannot find, so this one stays and explains. Edges removed rather than
 * traffic lowered — the starter's one finding at rest is an edge that retries
 * without a timeout, so a design with no edges is the honest empty case.
 */
export const NothingToReport: Story = {
  decorators: [canvasHarness({ scene: designScene({ edges: [] }) })],
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/no issues at the current traffic/i)).toBeVisible();
    await expect(canvas.queryByText(/issues are hidden/i)).toBeNull();
  },
};

/**
 * The reasoning, opened from the rule that made the claim.
 *
 * Hovering previews it; pressing fixes it, so the pointer can travel into the
 * panel and scroll the two texts without them vanishing — which is the reason this is
 * a `Popover` and not one of the board's hover tooltips. Escape and a click
 * outside both dismiss.
 */
export const Explained: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
  play: async ({ canvas, userEvent }) => {
    const [why] = await canvas.findAllByRole("button", { name: /^why /i });
    if (!why) throw new Error("expected a rule reference per finding");
    await userEvent.click(why);

    const dialog = await screen.findByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(within(dialog).getByRole("heading", { name: "What it means" })).toBeVisible();
    await expect(within(dialog).getByRole("heading", { name: "How to fix it" })).toBeVisible();

    // A press inside the explanation keeps it open.
    await userEvent.click(within(dialog).getByRole("heading", { name: "What it means" }));
    await expect(dialog).toBeVisible();
  },
};

/**
 * The help, from the slot the severity icon was in.
 *
 * At rest the slot says how bad this is; with the pointer on the row it says
 * what can be done about it. They are the same 16 pixels, so nothing shifts —
 * and a rule with no `fix` never grows a wrench, which is why the list can stay
 * one row shape. `WithoutAFix` above is that case.
 */
export const Fixing: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
  play: async ({ canvas, userEvent }) => {
    // By the finding that fires at 12x, so the click waits for the worker's answer at 12x.
    const [wrench] = await canvas.findAllByRole(
      "button",
      { name: /^preview fix for retry storm/i },
      AFTER_THE_SOLVE,
    );
    if (!wrench) throw new Error("expected a fix control on a rule that ships one");
    await userEvent.click(wrench);

    /*
     * At 12x each copy of the ledger takes each write. More replicas end the storm, and nearly as
     * many requests fail, so the dialog offers no fix and names where they fail.
     */
    const dialog = await screen.findByRole("dialog");
    await waitFor(
      () =>
        expect(dialog).toHaveTextContent(
          /More replicas do not help.*of the requests still fail, most of them at Checkout API/,
        ),
      { timeout: 10_000 },
    );
  },
};

/**
 * A node that fails only because of a node below has no line of its own: the issue at the cause
 * names it, and its name selects it.
 */
export const AlsoFailing: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 16 })],
  play: async ({ canvas }) => {
    await expect(
      (await canvas.findAllByText(/^Also failing:/, undefined, AFTER_THE_SOLVE))[0],
    ).toBeVisible();
  },
};

/** A trust zone around the store: the hop into it has no network time, and only the user knows it. */
export const AskingForAFigure: Story = {
  decorators: [
    canvasHarness({
      scene: designScene({
        groups: [{ id: "zone", label: "Payments", tags: ["trust-zone"], childIds: ["ledger"] }],
      }),
    }),
  ],
  play: async ({ canvas }) => {
    const [ask] = await canvas.findAllByRole("button", {
      name: /^set network time for sync call across a trust zone/i,
    });
    await expect(ask).toBeInTheDocument();
  },
};
