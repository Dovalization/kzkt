import { expect, screen } from "storybook/test";

import { HistoryPanel } from "@/components/canvas/history-panel";

import { canvasHarness } from "../canvas/harness";
import { holdActionsPending } from "../stub-control";

import type { HistoryEntryRecord } from "@/storage/design/history";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Who changed what, and the owner's route back.
 *
 * The panel was going to be session-only. It stopped being defensible the
 * moment a design became a shared document: a shared document with no record of
 * who changed it is a different product from a private scratchpad. So the log
 * is persisted, written in the same transaction as the design column so the two
 * cannot disagree.
 *
 * Three details the stories below show. Names are WITHHELD below `editor` — a
 * `null` author renders no avatar at all, and it deliberately does not
 * distinguish "you may not see this" from "that account is gone". A revert is
 * an ordinary `Command`, so it appears in the log as its own entry and is
 * itself revertible. And `canRevert` is the owner and only the owner; the
 * Server Action refuses everyone else regardless, so this only decides whether
 * a control that would fail is shown at all.
 *
 * `HistoryEntryRecord` is imported as a TYPE — `storage/history.ts` is
 * server-only, and a value import would pull Postgres into the bundle.
 */
const meta = {
  title: "App/HistoryPanel",
  component: HistoryPanel,
  tags: ["autodocs"],
  decorators: [canvasHarness()],
  args: {
    designId: "cmd8x2k1a0001qz3f7t9v0abc",
    currentUserId: "u_owner",
    canRevert: true,
  },
} satisfies Meta<typeof HistoryPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const at = (minutesAgo: number) => new Date(Date.UTC(2026, 7, 17, 14, 0) - minutesAgo * 60_000);

const OWNER = {
  userId: "u_owner",
  name: "Guilherme Doval",
  email: "ada@example.test",
  image: null,
};

const ADA = { userId: "u_ada", name: "Ada Lovelace", email: "ada@example.test", image: null };

const ENTRIES: HistoryEntryRecord[] = [
  {
    logPosition: 44,
    createdAt: at(2),
    command: { op: "setReplicas", nodeId: "records", replicas: 4 },
    label: "scaled the store to 4",
    undoesLogPosition: null,
    author: ADA,
  },
  {
    // A revert, which is why it wears a rotate glyph instead of an avatar.
    logPosition: 43,
    createdAt: at(9),
    command: { op: "setParam", nodeId: "orders", key: "serviceTimeMs", value: 12 },
    label: "reverted “raised the service time”",
    undoesLogPosition: 41,
    author: OWNER,
  },
  {
    logPosition: 42,
    createdAt: at(14),
    command: { op: "setTitle", title: "Checkout write path" },
    label: "renamed the design",
    undoesLogPosition: null,
    author: OWNER,
  },
  {
    logPosition: 41,
    createdAt: at(31),
    command: { op: "setParam", nodeId: "orders", key: "serviceTimeMs", value: 40 },
    label: "raised the service time",
    undoesLogPosition: null,
    author: ADA,
  },
  {
    // No author. Either the reader is below `editor` or the account is gone —
    // and the panel does not say which.
    logPosition: 40,
    createdAt: at(58),
    command: { op: "removeEdge", edgeId: "edge-orders" },
    label: "removed an edge",
    undoesLogPosition: null,
    author: null,
  },
];

export const Closed: Story = { args: { initialEntries: ENTRIES } };

export const Open: Story = {
  args: { initialEntries: ENTRIES },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /history/i }));
  },
};

/** An editor's view: the same log, without the route back. */
export const WithoutRevert: Story = {
  args: { initialEntries: ENTRIES, canRevert: false },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /history/i }));
  },
};

/** A document nobody has edited since the log existed. */
export const Empty: Story = {
  args: { initialEntries: [] },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /history/i }));
  },
};

/**
 * The confirm step, against a server that never answers.
 *
 * One `isPending` covers the whole panel — the read that fills the list and the
 * write that reverts — so with the session held unresolved the confirm button
 * is already in flight when the step opens. That is the panel's real
 * behaviour rather than a staged one: it does not offer a revert it could not
 * currently perform.
 */
export const Reverting: Story = {
  args: { initialEntries: ENTRIES },
  beforeEach: holdActionsPending,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /history/i }));
    const [newest] = await screen.findAllByRole("button", { name: /^revert to /i });
    if (!newest) throw new Error("expected a revert control per entry");
    await userEvent.click(newest);

    await expect(await screen.findByRole("button", { name: "Reverting…" })).toBeDisabled();
  },
};
