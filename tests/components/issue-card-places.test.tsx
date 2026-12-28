import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";

import { BottomPanel, BottomPanelProvider } from "@/components/canvas/bottom-panel";
import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { Issues } from "@/components/canvas/inspector/node-status";
import { useIssues } from "@/components/canvas/issues-provider";
import { manyCallsScene } from "@/stories/canvas/harness";

/** The places of an issue on its card: a line for each, and a long list ends in the panel. */

const TITLE = "Retries with no timeout";
const RULE_ID = "retry.without-timeout";

/** The issue as the inspector lists it for one call. */
function CallIssues({ edgeId }: { edgeId: string }) {
  const issues = useIssues().filter(({ ruleId }) => ruleId === RULE_ID);
  return <Issues issues={issues} at={{ kind: "edge", id: edgeId }} />;
}

const open = (callCount: number, inspectedEdgeId?: string) => {
  render(
    <CanvasProviders scene={manyCallsScene(callCount)}>
      <BottomPanelProvider>
        <BottomPanel />
      </BottomPanelProvider>
      {inspectedEdgeId !== undefined && (
        <div data-testid="inspector">
          <CallIssues edgeId={inspectedEdgeId} />
        </div>
      )}
    </CanvasProviders>,
  );
  return userEvent.setup();
};

type User = ReturnType<typeof userEvent.setup>;

const openCard = async (user: User, row: HTMLElement = document.body) => {
  await user.click(within(row).getByRole("button", { name: `Why ${TITLE.toLowerCase()}` }));
  return await screen.findByRole("dialog", { name: TITLE });
};

const openInspectorCard = async (user: User) => {
  const inspector = screen.getByTestId("inspector");
  await user.click(within(inspector).getByRole("button", { name: "1 issue" }));
  return await openCard(user, await screen.findByRole("dialog", { name: "Issues" }));
};

const readPlaces = (card: HTMLElement) =>
  within(card)
    .queryAllByRole("listitem")
    .map((item) => item.textContent);

const callTo = (number: number) => `Checkout API to Order shard ${number.toString()}`;
const callsTo = (count: number) => Array.from({ length: count }, (_, index) => callTo(index + 1));

const findExpander = (callCount: number) =>
  screen.findByRole("button", { name: `${callCount.toString()} calls: ${TITLE.toLowerCase()}` });

beforeAll(() => {
  // jsdom has no layout, and no scroll to go with it.
  Element.prototype.scrollIntoView = () => undefined;
});

describe("the places on the card of an issue", () => {
  it("names one place in a line, with no list", async () => {
    const user = open(1);

    const card = await openCard(user);

    expect(within(card).queryByRole("list")).toBeNull();
    expect(within(card).getAllByRole("button", { name: callTo(1) })).toHaveLength(1);
  });

  it.each([2, 6])("lists all of %i places, one to a line", async (callCount) => {
    const user = open(callCount);

    const card = await openCard(user);

    expect(readPlaces(card)).toEqual(callsTo(callCount));
    expect(within(card).queryByRole("button", { name: /more$/ })).toBeNull();
  });

  it("shows five of twelve places and says how many more there are", async () => {
    const user = open(12);

    const card = await openCard(user);

    expect(readPlaces(card)).toEqual([...callsTo(5), "and 7 more"]);
  });

  it("unfolds the list of its row from the last line, and goes to it", async () => {
    const user = open(12);
    const expander = await findExpander(12);
    const card = await openCard(user);

    await user.click(within(card).getByRole("button", { name: "and 7 more" }));

    expect(screen.queryByRole("dialog", { name: TITLE })).toBeNull();
    expect(expander).toHaveAttribute("aria-expanded", "true");
    expect(expander).toHaveFocus();
    expect(screen.getByRole("button", { name: callTo(12) })).toBeInTheDocument();
  });

  it("puts the call of the inspector first, and opens a closed panel at the list", async () => {
    const user = open(12, "orders-shard-9");
    await user.click(screen.getByRole("button", { name: "Collapse the panel" }));
    const card = await openInspectorCard(user);
    expect(readPlaces(card)).toEqual([callTo(9), ...callsTo(4), "and 7 more"]);

    await user.click(within(card).getByRole("button", { name: "and 7 more" }));

    const expander = await findExpander(12);
    expect(expander).toHaveAttribute("aria-expanded", "true");
    expect(expander).toHaveFocus();

    // The request is spent: the panel opens again as it always does.
    await user.click(screen.getByRole("button", { name: "Collapse the panel" }));
    await user.click(screen.getByRole("button", { name: "Expand the panel" }));
    expect(await findExpander(12)).toHaveAttribute("aria-expanded", "false");
  });
});
