import { expect, screen, userEvent, waitFor } from "storybook/test";

import { Button } from "@/components/ui/button";
import { toast, Toaster, toNamedMessage } from "@/components/ui/toast";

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
  await waitFor(() => {
    const [newest] = document.querySelectorAll("[data-slot=toast]");
    void expect(newest && getComputedStyle(newest).opacity).toBe("1");
  });
};

const COPIED: ToastOptions = {
  ...toNamedMessage({ action: "Copied", name: "checkout.design.yaml", thing: "the file" }),
  type: "success",
};
const UPDATED: ToastOptions = {
  title: "KZKT was updated",
  description: "Your work is saved.",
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
