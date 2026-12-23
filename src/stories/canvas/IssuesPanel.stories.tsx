import { expect, screen, within } from "storybook/test";

import { IssuesPanel } from "@/components/canvas/issues-panel";

import { AFTER_THE_SOLVE, canvasHarness, designScene, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What the rules noticed, filed under the thing they noticed it about.
 *
 * It takes no props — every group and row below comes from a real `solve()`
 * over the corpus scene, graded by the real rule corpus, so the interesting
 * axis is the SCENE and the traffic rather than an argument. The same component
 * renders one group, several, or a sentence saying there is nothing.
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
 * One finding, listed once under both subjects it names — `checkout.fan-out`
 * retries two calls with no timeout, so a freshly seeded board already has
 * something to say, and the heading names both calls.
 *
 * Each heading wears the marks the board draws its endpoints with, resolved
 * through `shared/lib/component-icons.ts` so the panel cannot call a cache
 * something the card face does not. It is the type as an icon rather than as a
 * second dim string, for the reason `nodeLabel` makes that string redundant.
 */
export const OneFindingTwoSubjects: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
  play: async ({ canvas, canvasElement }) => {
    // The arrow separates the endpoints, so its parent is the heading holding
    // both of them: the edge's mark, and the arrow.
    await canvas.findAllByText("Retries with no timeout");
    const arrows = [...canvasElement.querySelectorAll("svg.lucide-arrow-right")];

    await expect(arrows).toHaveLength(2);
    arrows.forEach((arrow) => {
      expect(arrow.parentElement?.querySelectorAll("svg")).toHaveLength(2);
      expect(arrow.parentElement?.querySelector("svg.lucide-kzkt-edge")).not.toBeNull();
    });
    await expect(canvas.getAllByText("Retries with no timeout")).toHaveLength(1);
  },
};

/**
 * Turned up until the design gives way, so findings land on several subjects.
 *
 * This is where the grouping earns itself: a subject holding two findings is
 * one place to go and look, which a flat ranked list never said.
 */
export const SeveralGroups: Story = {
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
    await expect(await canvas.findByText(/nothing to report/i)).toBeVisible();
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

    const explanation = dialog.querySelector<HTMLElement>("[tabindex='0']");
    if (!explanation) throw new Error("expected the explanation to scroll");
    await userEvent.click(explanation);

    await expect(explanation).toHaveFocus();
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
      { name: /^preview fix for waiting with no timeout on a saturated node/i },
      AFTER_THE_SOLVE,
    );
    if (!wrench) throw new Error("expected a fix control on a rule that ships one");
    await userEvent.click(wrench);

    /*
     * At 12x each copy of the ledger takes each write, so no number of replicas is enough. The
     * dialog says so, and its button leads to the ledger (ADR-052).
     */
    await expect(
      await screen.findByText(
        /^No number of replicas of Order ledger can serve this load/,
        undefined,
        {
          timeout: 10_000,
        },
      ),
    ).toBeVisible();
    await expect(screen.getByRole("button", { name: "Show Order ledger" })).toBeVisible();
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
