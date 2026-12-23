import { expect, fireEvent, screen, waitFor } from "storybook/test";

import { HelpText, InfoHint, InfoPopover } from "@/components/ui/info-hint";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

const LONG_TEXT =
  "Replicas spread its reads, not its writes. Every replica applies every write, so a second replica leaves a write break where it was. Shards are what move it: 2.75× the shards is nearly 2.75× the write capacity.";

/**
 * The way in to the rest of a help text that shows only its first sentence. It opens on hover,
 * on keyboard focus and on a press or tap, and it is a button named for what it explains.
 */
const meta = {
  title: "UI/InfoHint",
  component: InfoHint,
  tags: ["autodocs"],
  args: { subject: "Shards", text: LONG_TEXT },
} satisfies Meta<typeof InfoHint>;

export default meta;

type Story = StoryObj<typeof meta>;

export const BesideATitle: Story = {
  render: (args) => (
    <div className="flex items-center gap-1 p-16 text-sm">
      <span>Shards</span>
      <InfoHint {...args} />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole("button", { name: "More about Shards" });
    await userEvent.click(button);

    await expect(await screen.findByText(/Every replica applies every write/)).toBeVisible();
    await expect(button).toHaveAttribute("aria-expanded", "true");
  },
};

export const OpensOnKeyboardFocus: Story = {
  render: (args) => (
    <div className="p-16 text-sm">
      <button type="button">Before</button>
      <InfoHint {...args} />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.tab();
    await userEvent.tab();

    await expect(canvas.getByRole("button", { name: "More about Shards" })).toHaveFocus();
    await expect(await screen.findByText(/Every replica applies every write/)).toBeVisible();

    await userEvent.tab();
    await waitFor(() => expect(screen.queryByText(/Every replica applies every write/)).toBeNull());
  },
};

/** The panel is at the end of the page, so a focus that is not handed over starts again at the top. */
export const TabGoesOnToWhatFollows: Story = {
  render: (args) => (
    <div className="p-16 text-sm">
      <button type="button">Before</button>
      <InfoHint {...args} />
      <button type="button">After</button>
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("button", { name: "More about Shards" }).focus();
    await expect(await screen.findByText(/Every replica applies every write/)).toBeVisible();

    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "After" })).toHaveFocus();
    await waitFor(() => expect(screen.queryByText(/Every replica applies every write/)).toBeNull());

    await userEvent.tab({ shift: true });
    await expect(canvas.getByRole("button", { name: "More about Shards" })).toHaveFocus();
  },
};

/** A panel with a link in it, as the formula of a figure: Tab goes in, through the link and on. */
export const TabGoesThroughTheLinksInThePanel: Story = {
  render: () => (
    <div className="p-16 text-sm">
      <button type="button">Before</button>
      <InfoPopover buttonLabel="Formula for utilisation" popoverLabel="Formula">
        <button type="button">Order ledger</button>
      </InfoPopover>
      <button type="button">After</button>
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("button", { name: "Formula for utilisation" }).focus();
    const link = await screen.findByRole("button", { name: "Order ledger" });

    await userEvent.tab();
    await expect(link).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "After" })).toHaveFocus();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Formula" })).toBeNull());
  },
};

/** A figure's name, dotted, opens its panel in the place of an ⓘ, and the button keeps the name. */
export const AFiguresNameOpensItsPanel: Story = {
  render: () => (
    <div className="p-16 text-sm">
      <InfoPopover label="p99" buttonLabel="Why p99 is 1.4 s" popoverLabel="p99">
        <span>Waits on Order ledger</span>
      </InfoPopover>
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    const name = canvas.getByRole("button", { name: "Why p99 is 1.4 s" });
    await expect(name).toHaveTextContent("p99");

    await userEvent.hover(name);

    await expect(await screen.findByText("Waits on Order ledger")).toBeVisible();
  },
};

/** Safari sends a click and no focus, so nothing blurs the button before the keyboard reaches it. */
export const OpensOnFocusAfterAPressWithNoFocus: Story = {
  render: (args) => (
    <div className="p-16 text-sm">
      <InfoHint {...args} />
    </div>
  ),
  play: async ({ canvas }) => {
    const button = canvas.getByRole("button", { name: "More about Shards" });
    fireEvent.pointerDown(button);
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: "Escape" });
    await waitFor(() => expect(screen.queryByText(/Every replica applies every write/)).toBeNull());

    button.focus();

    await expect(await screen.findByText(/Every replica applies every write/)).toBeVisible();
  },
};

export const OpensOnHover: Story = {
  render: (args) => (
    <div className="p-16 text-sm">
      <InfoHint {...args} />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.hover(canvas.getByRole("button", { name: "More about Shards" }));

    await expect(await screen.findByText(/Every replica applies every write/)).toBeVisible();
  },
};

export const ClosesOnEscape: Story = {
  render: (args) => (
    <div className="p-16 text-sm">
      <InfoHint {...args} />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More about Shards" }));
    await screen.findByText(/Every replica applies every write/);

    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByText(/Every replica applies every write/)).toBeNull());
  },
};

const PANEL_WORDS = /Every replica applies every write/;
const SETTLE_MS = 500;

const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, SETTLE_MS);
  });

/** Enter on the button after a focus opened its panel keeps the panel, and a second Enter closes it. */
export const EnterKeepsWhatAFocusOpened: Story = {
  render: (args) => (
    <div className="p-16 text-sm">
      <button type="button">Before</button>
      <InfoHint {...args} />
    </div>
  ),
  play: async ({ userEvent }) => {
    await userEvent.tab();
    await userEvent.tab();
    await expect(await screen.findByText(PANEL_WORDS)).toBeVisible();

    await userEvent.keyboard("{Enter}");
    await settle();
    await expect(screen.getByText(PANEL_WORDS)).toBeVisible();

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByText(PANEL_WORDS)).toBeNull());
  },
};

/** A press after a hover opened the panel keeps it, so the pointer can leave without closing it. */
export const APressKeepsWhatAHoverOpened: Story = {
  render: (args) => (
    <div className="flex flex-col items-start gap-24 p-16 text-sm">
      <InfoHint {...args} />
      <span>Elsewhere</span>
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole("button", { name: "More about Shards" });
    await userEvent.hover(button);
    await expect(await screen.findByText(PANEL_WORDS)).toBeVisible();

    await userEvent.click(button);
    await userEvent.hover(canvas.getByText("Elsewhere"));
    await settle();
    await expect(screen.getByText(PANEL_WORDS)).toBeVisible();

    await userEvent.click(button);
    await waitFor(() => expect(screen.queryByText(PANEL_WORDS)).toBeNull());
  },
};

/**
 * A press in a panel that a hover opened keeps it, as the preview of a fix needs: it opens from a
 * button in the panel, and the pointer then leaves for it. Escape still closes the panel.
 */
export const APressInThePanelKeepsIt: Story = {
  render: () => (
    <div className="flex flex-col items-start gap-24 p-16 text-sm">
      <InfoPopover buttonLabel="Issues of Checkout API" popoverLabel="Issues" label="1 issue">
        <button type="button">Preview fix</button>
      </InfoPopover>
      <span>Elsewhere</span>
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.hover(canvas.getByRole("button", { name: "Issues of Checkout API" }));
    const preview = await screen.findByRole("button", { name: "Preview fix" });

    await userEvent.click(preview);
    await userEvent.hover(canvas.getByText("Elsewhere"));
    await settle();
    await expect(screen.getByRole("dialog", { name: "Issues" })).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Issues" })).toBeNull());
  },
};

/** With nothing pressed, the pointer that leaves closes what a hover opened. */
export const ThePointerThatLeavesClosesWhatAHoverOpened: Story = {
  render: (args) => (
    <div className="flex flex-col items-start gap-24 p-16 text-sm">
      <InfoHint {...args} />
      <span>Elsewhere</span>
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.hover(canvas.getByRole("button", { name: "More about Shards" }));
    await expect(await screen.findByText(PANEL_WORDS)).toBeVisible();

    await userEvent.hover(canvas.getByText("Elsewhere"));

    await waitFor(() => expect(screen.queryByText(PANEL_WORDS)).toBeNull());
  },
};

export const OneSentenceHasNoButton: Story = {
  args: { text: "How many shards the data is split across." },
  render: (args) => (
    <div className="p-16 text-sm">
      <span>Shards</span>
      <InfoHint {...args} />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};

export const FirstSentenceThenTheButton: Story = {
  render: (args) => (
    <HelpText
      subject={args.subject}
      text={args.text}
      className="max-w-72 p-16 text-sm text-muted-foreground"
    />
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Replicas spread its reads, not its writes\./)).toBeVisible();
    await expect(canvas.queryByText(/Every replica applies every write/)).toBeNull();
    await expect(canvas.getByRole("button", { name: "More about Shards" })).toBeVisible();
  },
};
