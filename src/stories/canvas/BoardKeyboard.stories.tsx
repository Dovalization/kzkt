import { expect, waitFor, within } from "storybook/test";

import { buildEdgeSelection, buildNodeSelection } from "@/board/store";
import { Canvas } from "@/components/canvas/canvas";

import { designScene, NODE } from "./harness";
import { type BrowserInput, importBrowserInput } from "./real-pointer";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The board's menu from a keyboard. The board is drawn in Pixi and takes no focus, so the menu key
 * and Shift+F10 open the menu that a right-click opens, and Escape gives the focus back.
 *
 * The steps need the trusted keys of `vitest/browser`. A person who opens the story in Storybook
 * gets the page and no steps.
 */
const meta = {
  title: "Canvas/BoardKeyboard",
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

const countNodes = (): number => window.designStore?.getState().design.nodes.length ?? 0;

const expectNodes = (count: number): Promise<void> =>
  waitFor(() => {
    expect(countNodes()).toBe(count);
  });

const openBoard = async (canvasElement: HTMLElement): Promise<BrowserInput | undefined> => {
  const input = await importBrowserInput();
  await input?.page.viewport(1280, 800);
  await waitFor(
    () => {
      expect(canvasElement.querySelector(".board canvas")).not.toBeNull();
    },
    { timeout: 10_000 },
  );
  return input;
};

// A menu is drawn in a portal, outside the story.
const screen = within(document.body);

const waitForNoMenu = (): Promise<void> =>
  waitFor(() => {
    expect(screen.queryByRole("menu")).toBeNull();
  });

const selectTheCheckout = (): void => {
  window.interactionStore?.getState().setSelection(buildNodeSelection([NODE.orders]));
};

export const DuplicatesFromTheMenu: Story = {
  play: async ({ canvasElement }) => {
    const input = await openBoard(canvasElement);
    if (!input) return;
    const before = countNodes();
    selectTheCheckout();

    await input.userEvent.keyboard("{Shift>}{F10}{/Shift}");
    const duplicate = await screen.findByRole("menuitem", { name: "Duplicate" });
    // "Change component…" comes first for one node, so Duplicate is the second item.
    await input.userEvent.keyboard("{ArrowDown}{ArrowDown}");
    await waitFor(() => {
      expect(duplicate).toHaveFocus();
    });
    await input.userEvent.keyboard("{Enter}");

    await expectNodes(before + 1);
    await waitForNoMenu();
  },
};

export const SelectsAllAndGivesTheFocusBack: Story = {
  play: async ({ canvasElement }) => {
    const input = await openBoard(canvasElement);
    if (!input) return;
    const before = countNodes();
    const frameButton = screen.getByRole("button", { name: "Frame the whole design" });

    frameButton.focus();
    await input.userEvent.keyboard("{ContextMenu}");
    await expect(await screen.findByRole("menuitem", { name: "Select all" })).toBeVisible();
    await input.userEvent.keyboard("{Escape}");
    await waitForNoMenu();
    await waitFor(() => {
      expect(frameButton).toHaveFocus();
    });

    // Select all, then the same key again, reaches every node with no pointer.
    await input.userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await screen.findByRole("menuitem", { name: "Select all" });
    await input.userEvent.keyboard("{ArrowDown}{Enter}");
    await waitForNoMenu();
    await input.userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await screen.findByRole("menuitem", { name: "Duplicate" });
    await input.userEvent.keyboard("{ArrowDown}{Enter}");

    await expectNodes(before * 2);
    await waitForNoMenu();
  },
};

/** The node behind a window stays, whatever key is pressed on a button of the window. */
export const DeleteInAWindow: Story = {
  play: async ({ canvasElement }) => {
    const input = await openBoard(canvasElement);
    if (!input) return;
    const before = countNodes();
    selectTheCheckout();
    const title = canvasElement.querySelector<HTMLElement>("header h1 button");
    if (!title) throw new Error("the header should show the title");
    title.focus();
    await input.userEvent.keyboard("{Enter}");
    const window = within(await screen.findByRole("dialog", { name: "Title and location" }));

    window.getByRole("button", { name: "Cancel" }).focus();
    await input.userEvent.keyboard("{Delete}{Backspace}");
    await expect(countNodes()).toBe(before);

    await input.userEvent.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await expect(title).toHaveFocus();
    await input.userEvent.keyboard("{Delete}");
    await expectNodes(before - 1);
  },
};

export const KeysWithNoMenuOpen: Story = {
  play: async ({ canvasElement }) => {
    const input = await openBoard(canvasElement);
    if (!input) return;
    const before = countNodes();
    selectTheCheckout();

    await input.userEvent.keyboard("{ControlOrMeta>}d{/ControlOrMeta}");
    await expectNodes(before + 1);

    await input.userEvent.keyboard("{Escape}");
    await input.userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
    await input.userEvent.keyboard("{ControlOrMeta>}d{/ControlOrMeta}");
    await expectNodes((before + 1) * 2);
  },
};

const selectTheRetriedCall = (): void => {
  const design = window.designStore?.getState().design;
  const edge = design?.edges.find((each) => each.retry !== undefined);
  if (!edge) throw new Error("the design should retry a call");
  window.interactionStore?.getState().setSelection(buildEdgeSelection(edge.id));
};

/** The focus stays near what the key took away, so the next Tab does not start at the top. */
export const FocusAfterADelete: Story = {
  play: async ({ canvasElement }) => {
    const input = await openBoard(canvasElement);
    if (!input) return;
    const issues = within(screen.getByRole("region", { name: "Issues and history" }));
    // The issue of the two retried calls names them when it is opened.
    const calls = await issues.findByRole("button", { name: /^2 calls:/ }, { timeout: 10_000 });
    await input.userEvent.click(calls);
    const [link] = await issues.findAllByRole("button", { name: / to / });
    if (!link) throw new Error("an issue should name an edge");
    selectTheRetriedCall();
    await input.userEvent.keyboard("{Tab}");
    link.focus();
    await input.userEvent.keyboard("{Delete}");
    await waitFor(() => {
      expect(issues.getByRole("tab", { name: /^Issues/ })).toHaveFocus();
    });
    await screen.findByText("Deleted");
    await expect(issues.getByRole("tab", { name: /^Issues/ })).toHaveFocus();

    window.designStore?.getState().undo();
    selectTheRetriedCall();
    const menu = await screen.findByRole("button", { name: "More actions" });
    menu.focus();
    await input.userEvent.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /^Delete/ });
    await input.userEvent.keyboard("{End}{Enter}");
    await waitFor(() => {
      expect(document.querySelector("[data-inspector-toggle]")).toHaveFocus();
    });
  },
};

const expectTheBoardKeys = async ({ userEvent }: BrowserInput): Promise<void> => {
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  const before = countNodes();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
  await waitFor(() => {
    expect(window.interactionStore?.getState().selection.nodes.size).toBe(before);
  });
  await userEvent.keyboard("{ControlOrMeta>}d{/ControlOrMeta}");
  await expectNodes(before * 2);
};

/** With the mouse the page has the focus after a window, so the keys of the board work at once. */
export const BoardKeysAfterAWindowWithTheMouse: Story = {
  play: async ({ canvasElement }) => {
    const input = await openBoard(canvasElement);
    if (!input) return;
    const { userEvent } = input;
    const title = canvasElement.querySelector<HTMLElement>("header h1 button");
    if (!title) throw new Error("the header should show the title");
    await userEvent.click(title);
    const dialog = within(await screen.findByRole("dialog", { name: "Title and location" }));
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await expectTheBoardKeys(input);
    window.designStore?.getState().undo();

    const issues = within(screen.getByRole("region", { name: "Issues and history" }));
    const [wrench] = await issues.findAllByRole(
      "button",
      { name: /^Preview fix for/ },
      { timeout: 10_000 },
    );
    if (!wrench) throw new Error("an issue should offer a fix");
    await userEvent.click(wrench);
    await userEvent.click(
      await screen.findByRole("button", { name: /^Apply / }, { timeout: 10_000 }),
    );
    await expectTheBoardKeys(input);
  },
};

/** The fix takes its line out of the list, and the next Tab goes on from the list. */
export const FocusAfterAFix: Story = {
  play: async ({ canvasElement }) => {
    const input = await openBoard(canvasElement);
    if (!input) return;
    const issues = within(screen.getByRole("region", { name: "Issues and history" }));
    const [wrench] = await issues.findAllByRole(
      "button",
      { name: /^Preview fix for/ },
      { timeout: 10_000 },
    );
    if (!wrench) throw new Error("an issue should offer a fix");
    wrench.focus();
    await input.userEvent.keyboard("{Enter}");
    const apply = await screen.findByRole("button", { name: /^Apply / }, { timeout: 10_000 });
    apply.focus();
    await input.userEvent.keyboard("{Enter}");
    await waitFor(() => {
      expect(issues.getByRole("tab", { name: /^Issues/ })).toHaveFocus();
    });
  },
};
