import { expect, screen } from "storybook/test";

import { SharePanel } from "@/components/canvas/share-panel";
import { Toaster } from "@/components/ui/toast";

import { holdActionsPending } from "../stub-control";

import type { ShareCollaborator, ShareOwner } from "@/components/canvas/share-panel";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Who can open this design, and what they can do once they have.
 *
 * Every entry state is a prop — visibility, the public role, the owner, the
 * collaborator rows. No session read, no context: the page computes the
 * viewer's role on the server and simply does not mount this for a viewer.
 * That is what makes it the richest thing here to story.
 *
 * Two behaviours worth knowing. The panel reports EXCLUSIVELY through toasts —
 * there is no inline error line anywhere in it — so the `Toaster` decorator is
 * not decoration, it is the only way a failure is visible. And the trigger's
 * icon shows the SAVED visibility while the section below shows the DRAFT, so
 * changing the dropdown without saving deliberately puts two different icons on
 * screen at once.
 *
 * A row that is not yours returns 404 rather than 403 everywhere behind this —
 * a 403 confirms the design exists.
 */
const meta = {
  title: "App/SharePanel",
  component: SharePanel,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <>
        <Toaster />
        <Story />
      </>
    ),
  ],
} satisfies Meta<typeof SharePanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const OWNER: ShareOwner = {
  name: "Guilherme Doval",
  email: "ada@example.test",
  image: null,
};

const COLLABORATORS: ShareCollaborator[] = [
  { userId: "u_ada", role: "editor", name: "Ada Lovelace", email: "ada@example.test", image: null },
  // No name — a magic-link account that never set one. The row falls back to
  // the email, and the initials come from its local part.
  { userId: "u_bob", role: "viewer", name: null, email: "bob@example.test", image: null },
  { userId: "u_kris", role: "viewer", name: "Kris Nova", email: "kris@example.test", image: null },
];

const BASE = {
  designId: "cmd8x2k1a0001qz3f7t9v0abc",
  designTitle: "Checkout write path",
  owner: OWNER,
};

/** Private — nobody but the owner, which is where every design starts. */
export const Private: Story = {
  args: { ...BASE, visibility: "private", publicRole: null, collaborators: [] },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /share/i }));
  },
};

/** Named people, each with a role you can click to flip. */
export const Restricted: Story = {
  args: { ...BASE, visibility: "restricted", publicRole: null, collaborators: COLLABORATORS },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /share/i }));
  },
};

/**
 * Public. The second dropdown — what a stranger with the link can do — exists
 * only in this state.
 */
export const PublicViewOnly: Story = {
  args: {
    ...BASE,
    visibility: "public",
    publicRole: "viewer",
    collaborators: COLLABORATORS.slice(0, 1),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /share/i }));
  },
};

/** Enough people to make the list scroll inside its own `max-h`. */
export const ManyCollaborators: Story = {
  args: {
    ...BASE,
    visibility: "restricted",
    publicRole: null,
    collaborators: [
      ...COLLABORATORS,
      {
        userId: "u_d",
        role: "viewer",
        name: "Dana Scully",
        email: "dana@example.test",
        image: null,
      },
      {
        userId: "u_e",
        role: "editor",
        name: "Eve Polastri",
        email: "eve@example.test",
        image: null,
      },
      {
        userId: "u_f",
        role: "viewer",
        name: "Frank Abagnale",
        email: "frank@example.test",
        image: null,
      },
    ],
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /share/i }));
  },
};

/** Closed. The trigger's icon is the whole signal — lock, people, or globe. */
export const Triggers: Story = {
  args: { ...BASE, visibility: "private", publicRole: null, collaborators: [] },
  render: (args) => (
    <div className="flex flex-wrap items-center gap-3">
      <SharePanel {...args} visibility="private" publicRole={null} />
      <SharePanel
        {...args}
        visibility="restricted"
        publicRole={null}
        collaborators={COLLABORATORS}
      />
      <SharePanel {...args} visibility="public" publicRole="viewer" />
    </div>
  ),
};

/** Mid-save, with the footer holding its width as "Save" becomes "Saving…". */
export const Saving: Story = {
  args: { ...BASE, visibility: "private", publicRole: null, collaborators: [] },
  beforeEach: holdActionsPending,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /share/i }));
    // Visibility is a Select, so the choice is an option rather than a button.
    await userEvent.click(await screen.findByRole("combobox", { name: /who can access/i }));
    await userEvent.click(await screen.findByRole("option", { name: /public/i }));
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));

    await expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();
  },
};

/** Revoking access, which is irreversible and so asks first. */
export const RemovingAccess: Story = {
  args: { ...BASE, visibility: "restricted", publicRole: null, collaborators: COLLABORATORS },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /share/i }));
    const [firstRemove] = await screen.findAllByRole("button", { name: /^remove /i });
    if (!firstRemove) throw new Error("expected a remove control per collaborator");
    await userEvent.click(firstRemove);

    await expect(await screen.findByText(/remove access\?/i)).toBeVisible();
  },
};
