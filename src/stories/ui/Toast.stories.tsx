import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test";

import { showNotReversed } from "@/components/canvas/undo-toast";
import { Button } from "@/components/ui/button";
import { toast, Toaster, toNamedMessage } from "@/components/ui/toast";
import { showFailure } from "@/components/workspace/show-failure";
import { toAppError } from "@/shared/errors/to-app-error";

import { type BrowserInput, importBrowserInput, waitUntilStill } from "../canvas/real-pointer";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The transient notice, and the only component here with no JSX API.
 *
 * `toast` is a module-level manager created once at import — call sites do
 * `toast.add(...)` with no hook and no context, and a single `<Toaster />`
 * mounted at the root renders whatever the manager holds. So a story cannot
 * compose a toast; it has to fire one, which the `play` functions below do.
 *
 * `timeout: 0` keeps a toast until it is closed, which is what makes it readable
 * long enough to look at here. `ToastAction` renders nothing unless `actionProps`
 * has `children` — an action with only an `onClick` is invisible.
 *
 * The viewport is fixed to the top of the frame and portalled to `body`, so it
 * appears above the preview padding rather than inside it.
 */
const meta = {
  title: "UI/Toast",
  component: Toaster,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <>
        <Toaster />
        <Story />
      </>
    ),
  ],
} satisfies Meta<typeof Toaster>;

export default meta;

type Story = StoryObj<typeof meta>;

type ToastOptions = Parameters<typeof toast.add>[0];

/** Fires the messages and waits for the newest to finish its entrance, so that axe reads it. */
const show = async (...messages: ToastOptions[]) => {
  messages.forEach((message) => toast.add({ timeout: 0, ...message }));
  await waitForNewest();
};

/** The newest message, once its entrance is over. A red one is in its alert too. */
const waitForNewest = async (): Promise<Element | undefined> => {
  await waitFor(() => {
    const [newest] = document.querySelectorAll("[data-slot=toast]");
    void expect(newest && getComputedStyle(newest).opacity).toBe("1");
  });
  return document.querySelectorAll("[data-slot=toast]")[0];
};

const COPIED: ToastOptions = {
  ...toNamedMessage({ action: "Copied", name: "checkout.design.yaml", thing: "the file" }),
  type: "success",
};
const UPDATED: ToastOptions = {
  title: "This is a new version",
  description: "The page reloaded to open it. Your work is saved.",
  type: "info",
};
const STAYING: ToastOptions = {
  title: "Staying on this branch",
  description: "A switch would lose your changes.",
  type: "warning",
  actionProps: { children: "Commit" },
};
const NOT_SYNCED: ToastOptions = {
  title: "Could not sync",
  description: "Commit your changes first.",
  type: "error",
  actionProps: { children: "Commit" },
};

const LONG_NAME: ToastOptions = {
  ...toNamedMessage({
    action: "Could not delete",
    name: "feat/checkout-timeout-and-retry-budget-for-the-payment-api",
    thing: "the branch",
  }),
  type: "error",
};
const LONG_BUTTON: ToastOptions = {
  title: "Pushed main",
  type: "success",
  actionProps: { children: "Open a merge request" },
};

export const Success: Story = {
  render: () => <span />,
  play: () => show(COPIED),
};

export const Information: Story = {
  render: () => <span />,
  play: () => show(UPDATED),
};

export const Warning: Story = {
  render: () => <span />,
  play: () => show(STAYING),
};

export const Failure: Story = {
  render: () => <span />,
  play: () => show(NOT_SYNCED),
};

export const TitleOnly: Story = {
  render: () => <span />,
  play: () => show({ title: "Could not commit", type: "error" }),
};

/** A tab from before a deployment asks for a part of the app that is gone, at its first sync. */
export const ANewVersionAtTheFirstSync: Story = {
  render: () => <span />,
  play: async () => {
    const missingPart = Object.assign(new Error("Loading chunk 412 failed."), {
      name: "ChunkLoadError",
    });
    showFailure({ title: "Could not sync", error: toAppError(missingPart) });
    await waitFor(() => {
      const [newest] = document.querySelectorAll<HTMLElement>("[data-slot=toast]");
      void expect(newest && getComputedStyle(newest).opacity).toBe("1");
    });
    const [newest] = document.querySelectorAll<HTMLElement>("[data-slot=toast]");
    const card = within(newest as HTMLElement);
    await expect(card.getByText("A new version is available.")).toBeVisible();
    await expect(card.getByRole("button", { name: "Reload" })).toBeVisible();
  },
};

export const LongButton: Story = {
  render: () => <span />,
  play: () => show(LONG_BUTTON),
};

export const LongText: Story = {
  render: () => <span />,
  play: () =>
    show({
      title: "Moved to My local designs",
      description: "The old copy is still there.",
      type: "warning",
      actionProps: { children: "Show the copy" },
    }),
};

export const LongName: Story = {
  render: () => <span />,
  play: () => show(LONG_NAME),
};

/** An undo that changed nothing names the edit, and says which press goes on. */
export const UndoRefused: Story = {
  render: () => <span />,
  play: async () => {
    showNotReversed({ direction: "undo", editLabel: "added Redis", hasNext: true });
    const newest = await waitForNewest();
    await expect(newest).toHaveTextContent('Could not undo "added Redis"');
    await expect(newest).toHaveTextContent("Press undo again to undo the edit before it.");
  },
};

export const RedoRefusedWithALongLabel: Story = {
  render: () => <span />,
  play: async () => {
    showNotReversed({
      direction: "redo",
      editLabel: "set the replicas of the payment service",
      hasNext: false,
    });
    const newest = await waitForNewest();
    await expect(newest).toHaveTextContent("Could not redo the edit");
    await expect(newest).toHaveTextContent("payment service");
  },
};

/**
 * Stacked: the newest in front. The fan-out on hover and the hidden text of the cards behind are
 * only there with more than one.
 */
export const ThreeAtOnce: Story = {
  render: () => <span />,
  play: () => show(COPIED, STAYING, NOT_SYNCED),
};

/** What moves in the pile is what the card's transition names: a jump is a property it left out. */
export const Motion: Story = {
  render: () => <span />,
  play: async () => {
    await show(COPIED);
    const card = document.querySelector("[data-slot=toast]") as HTMLElement;
    const moving = getComputedStyle(card).transitionProperty;

    await expect(moving).toContain("translate");
    await expect(moving).toContain("scale");
    await expect(moving).toContain("height");
  },
};

const tabTo = async (target: Element, stops: number): Promise<void> => {
  if (stops === 0 || document.activeElement === target) return;
  await userEvent.tab();
  await tabTo(target, stops - 1);
};

/**
 * Drawn only while the pile is spread, which the keyboard does here. Each card is a stop, and so is
 * each of its buttons, so the button that clears them all comes after the last of them.
 */
export const ClearAll: Story = {
  render: () => <span />,
  play: async () => {
    await show(COPIED, STAYING);
    const clearAll = screen.getByRole("button", { name: "Clear all" });
    await expect(getComputedStyle(clearAll).opacity).toBe("0");

    await userEvent.tab();
    await waitFor(() => expect(getComputedStyle(clearAll).opacity).toBe("1"));
    await expect(clearAll.offsetWidth).toBe(26);

    // The keyboard on the button opens it into its words.
    await tabTo(clearAll, 8);
    await expect(clearAll).toHaveFocus();
    await waitFor(() => expect(clearAll.offsetWidth).toBe(76));
  },
};

/** The close button is not drawn at rest, and is there for the keyboard. */
export const CloseByKeyboard: Story = {
  render: () => <span />,
  play: async () => {
    await show(COPIED);
    const close = screen.getByRole("button", { name: "Close toast" });
    await expect(getComputedStyle(close).opacity).toBe("0");

    await userEvent.tab();
    await userEvent.tab();

    await expect(close).toHaveFocus();
    await waitFor(() => expect(getComputedStyle(close).opacity).toBe("1"));
  },
};

const pile = (): HTMLElement => {
  const viewport = document.querySelector<HTMLElement>("[data-slot=toast-viewport]");
  if (!viewport) throw new Error("the page should hold the pile");
  return viewport;
};

const findCards = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>("[data-slot=toast]:not([data-ending-style])"),
];

const WATCHED_MS = 600;

/** How many frames show the pile folded, from the next press until 0.6 s after it. */
const countFoldedFramesAfterAPress = (): Promise<number> =>
  new Promise((resolve) => {
    const viewport = pile();
    const startWatching = () => {
      const startedAtMs = performance.now();
      const watch = (foldedCount: number): void => {
        const count = viewport.hasAttribute("data-expanded") ? foldedCount : foldedCount + 1;
        if (performance.now() - startedAtMs >= WATCHED_MS) {
          resolve(count);
          return;
        }
        requestAnimationFrame(() => {
          watch(count);
        });
      };
      requestAnimationFrame(() => {
        watch(0);
      });
    };
    viewport.addEventListener("pointerdown", startWatching, { once: true });
  });

/** Spreads three messages with the real pointer, and gives the card at a place in the pile. */
const spreadThree = async (
  input: BrowserInput,
  position: number,
  messages: ToastOptions[] = [COPIED, STAYING, NOT_SYNCED],
): Promise<HTMLElement> => {
  await input.page.viewport(1280, 800);
  await show(...messages);
  const [front] = findCards();
  if (!front) throw new Error("the pile should hold three cards");
  await input.userEvent.hover(front);
  await waitFor(() => expect(pile()).toHaveAttribute("data-expanded"));
  const card = findCards()[position];
  if (!card) throw new Error("the pile should hold three cards");
  await waitUntilStill(card);
  return card;
};

const findClose = (card: HTMLElement): HTMLElement =>
  within(card).getByRole("button", { name: "Close toast" });

/** The pointer stays where it is while the card under it goes, which only a real one does. */
const closeWithTheRealPointer = async (position: number): Promise<void> => {
  const input = await importBrowserInput();
  if (!input) return;
  const card = await spreadThree(input, position);
  const foldedFrames = countFoldedFramesAfterAPress();

  await input.userEvent.click(findClose(card));

  await expect(await foldedFrames).toBe(0);
  await waitFor(() => expect(findCards()).toHaveLength(2));
};

/** The pile stays spread while a card of it is closed: the front one, the middle one, the last one. */
export const StaysSpreadAsTheFrontCloses: Story = {
  render: () => <span />,
  play: () => closeWithTheRealPointer(0),
};

export const StaysSpreadAsTheMiddleCloses: Story = {
  render: () => <span />,
  play: () => closeWithTheRealPointer(1),
};

export const StaysSpreadAsTheLastCloses: Story = {
  render: () => <span />,
  play: () => closeWithTheRealPointer(2),
};

/**
 * The press is low on the last card, below the margin that the area has round the two cards that
 * stay. Only the height that the pile keeps from the press holds the pointer in it.
 */
export const StaysSpreadAfterAPressLowOnTheLast: Story = {
  render: () => <span />,
  play: async () => {
    const input = await importBrowserInput();
    if (!input) return;
    // The oldest message is the last card of the pile, and this one has a button.
    const card = await spreadThree(input, 2, [STAYING, COPIED, NOT_SYNCED]);
    const commit = within(card).getByRole("button", { name: "Commit" });
    const lowInTheButton = { x: commit.offsetWidth / 2, y: commit.offsetHeight - 3 };
    const foldedFrames = countFoldedFramesAfterAPress();

    await input.userEvent.click(commit, { position: lowInTheButton });

    await expect(await foldedFrames).toBe(0);
    await waitFor(() => expect(findCards()).toHaveLength(2));
  },
};

/** The area that held the pile spread goes with the pointer, so it covers nothing of the page. */
export const FoldsWhenThePointerLeaves: Story = {
  render: () => <span />,
  play: async () => {
    const input = await importBrowserInput();
    if (!input) return;
    const card = await spreadThree(input, 2);
    const under = card.getBoundingClientRect();
    const button = document.createElement("button");
    button.textContent = "Under the pile";
    button.style.cssText = `position:fixed;left:${String(under.x)}px;top:${String(under.y)}px;z-index:1`;
    const press = fn();
    button.onclick = press;
    document.body.append(button);

    await input.userEvent.click(findClose(card));
    await waitFor(() => expect(findCards()).toHaveLength(2));
    const awayFromThePile = { position: { x: 20, y: 500 }, force: true };
    await input.userEvent.hover(document.documentElement, awayFromThePile);
    await waitFor(() => expect(pile()).not.toHaveAttribute("data-expanded"));

    await input.userEvent.click(button);
    button.remove();
    await expect(press).toHaveBeenCalledOnce();
  },
};

const KINDS: [string, ToastOptions[]][] = [
  ["Success", [COPIED]],
  ["Information", [UPDATED]],
  ["Warning", [STAYING]],
  ["Error", [NOT_SYNCED]],
  ["Title only", [{ title: "Could not commit", type: "error" }]],
  ["Long name", [LONG_NAME]],
  ["Long button", [LONG_BUTTON]],
  ["Three at once", [COPIED, STAYING, NOT_SYNCED]],
];

/** Each kind with a press, with the time on screen that it has in the app. */
export const TryIt: Story = {
  render: () => (
    <div className="flex min-h-64 flex-wrap items-end gap-3">
      {KINDS.map(([label, messages]) => (
        <Button
          key={label}
          variant="outline"
          onClick={() => {
            messages.forEach((message) => toast.add(message));
          }}
        >
          {label}
        </Button>
      ))}
    </div>
  ),
};
