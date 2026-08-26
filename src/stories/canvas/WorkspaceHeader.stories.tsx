import { WorkspaceHeader } from "@/components/canvas/workspace-header";
import { Button } from "@/components/ui/button";

import { canvasHarness, fixtureTitle, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The wordmark, the document's name, and the slots either side of it.
 *
 * The title is centred rather than sitting beside the logo, and it is editable
 * in place: hovering reveals a pencil, clicking it swaps in an input, and Enter
 * or blur commits. A rename dispatches `setTitle` like any other command and
 * raises a toast — but deliberately does NOT enter the undo stack, because
 * nobody reaches for undo after mistyping a name; they type it again.
 *
 * `account`, `share` and `history` are plain `ReactNode` slots, filled by the
 * server component that renders the page. The placeholders here stand in for
 * them so the layout is honest about how much room they take.
 */
const meta = {
  title: "Canvas/WorkspaceHeader",
  component: WorkspaceHeader,
  tags: ["autodocs"],
  /*
   * A scenario scene, deliberately — it passes no design id, so it joins no
   * room. A `design` scene opens a real WebSocket against whatever is serving
   * the page, and in Storybook that fails and latches, putting a "Reconnecting"
   * chip in a header story that is not about connection state at all. A
   * scenario's row is scratch state for an attempt rather than a shared
   * document, so this is a real configuration rather than a workaround.
   */
  decorators: [canvasHarness({ scene: scenarioScene() })],
  args: {
    readOnly: false,
    account: (
      <Button variant="ghost" size="icon-sm" aria-label="Account">
        GD
      </Button>
    ),
  },
} satisfies Meta<typeof WorkspaceHeader>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/*
 * `FullyDressed` stood here and had nothing left to fill. The header carried
 * three slots at Phase 26 — share, history, account — and now carries one:
 * sharing went with Phase 27, and the history slot with Phase 35, since the
 * panel it held read a table that no longer exists. `Default` IS fully dressed.
 */

/**
 * A document that cannot be edited from here — the badge says so, and the title
 * has no pencil.
 *
 * **No longer a viewer's header.** `readOnly` meant "the reader holds a viewer
 * role" until Phase 27; what sets it now is a repository-backed design whose
 * head could not be resolved, so there is nowhere to put a commit.
 */
export const ReadOnly: Story = {
  args: { readOnly: true },
};

/**
 * Mid-rename, which is the state the pencil leads to.
 *
 * Queried by the TITLE, because that is the control's whole accessible name —
 * the pencil is `aria-hidden`, so a screen reader hears the document's name on
 * a button and nothing about what pressing it does.
 */
export const Renaming: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: fixtureTitle() }));
  },
};
