import { useState } from "react";

import { expect, screen, waitFor } from "storybook/test";

import { ChooseMenu } from "@/components/ui/choose-menu";
import { SelectTrigger, SelectValue } from "@/components/ui/select";

import type { ChooseEntry } from "@/components/ui/choose-menu";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * One of several. The current entry has the menu's ground and its name in the cyan of a selected
 * node; the pointer has half that ground, and the keyboard adds a ring. What the model does not
 * count goes in the note at the bottom, never under an entry.
 */
const meta = {
  title: "UI/ChooseMenu",
  component: ChooseMenu,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta<typeof ChooseMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

type Call = "sync" | "async" | "awaited";

const CALLS: readonly ChooseEntry<Call>[] = [
  { value: "sync", name: "Synchronous", line: "The caller waits." },
  { value: "async", name: "Asynchronous", line: "The caller does not wait." },
  { value: "awaited", name: "Awaited", line: "Asynchronous, and the caller waits for a reply." },
];

const CALL_NOTE =
  "Not counted for asynchronous and awaited calls: a backlog, data that arrives late, and the order of messages.";

const STRATEGIES: readonly ChooseEntry<string>[] = [
  { value: "hash", name: "Hash", line: "Even distribution, no range scans." },
  { value: "range", name: "Range", line: "Range scans work; sequential keys create a hot shard." },
  {
    value: "round-robin",
    name: "Round robin",
    line: "Even by construction, but you cannot route a read to a known shard.",
    disabled: true,
  },
  { value: "geographic", name: "Geographic", line: "Locality wins; skew follows population." },
];

const ENTRY_POINTS: readonly ChooseEntry<string>[] = [
  { value: "mobile", name: "Mobile" },
  { value: "web", name: "Web" },
  { value: "partners", name: "Partner integrations from the public API" },
];

function Chooser<Value extends string>({
  label,
  initial,
  entries,
  note,
}: {
  label: string;
  initial: Value;
  entries: readonly ChooseEntry<Value>[];
  note?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <ChooseMenu
      value={value}
      entries={entries}
      onValueChange={setValue}
      {...(note !== undefined && { note })}
    >
      <SelectTrigger aria-label={label} className="w-56">
        <SelectValue />
      </SelectTrigger>
    </ChooseMenu>
  );
}

export const WithLinesAndANote: Story = {
  args: { value: "awaited", entries: CALLS, onValueChange: () => undefined, children: null },
  render: () => (
    <Chooser label="Call" initial={"awaited" as Call} entries={CALLS} note={CALL_NOTE} />
  ),
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("combobox").focus();
    await userEvent.keyboard("{Enter}");
    const current = await screen.findByRole("option", { name: "Awaited" });
    await expect(current).toHaveAttribute("aria-selected", "true");
    await expect(current).toHaveAccessibleDescription(
      "Asynchronous, and the caller waits for a reply.",
    );
    await expect(screen.getByRole("listbox")).toHaveAccessibleDescription(CALL_NOTE);

    await userEvent.keyboard("{ArrowUp}");
    await waitFor(() =>
      expect(screen.getByRole("option", { name: "Asynchronous" })).toHaveAttribute(
        "data-highlighted",
      ),
    );
  },
};

export const ADisabledEntryAndALongLine: Story = {
  args: { value: "hash", entries: STRATEGIES, onValueChange: () => undefined, children: null },
  render: () => <Chooser label="Sharding strategy" initial="hash" entries={STRATEGIES} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("combobox"));
    const disabled = await screen.findByRole("option", { name: "Round robin" });
    await expect(disabled).toHaveAttribute("aria-disabled", "true");
  },
};

export const NamesOnly: Story = {
  args: { value: "web", entries: ENTRY_POINTS, onValueChange: () => undefined, children: null },
  render: () => <Chooser label="Entry point" initial="web" entries={ENTRY_POINTS} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("combobox"));
    await userEvent.click(await screen.findByRole("option", { name: "Mobile" }));
    const trigger = canvas.getByRole("combobox", { name: "Entry point" });
    await expect(trigger).toHaveTextContent("Mobile");
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
