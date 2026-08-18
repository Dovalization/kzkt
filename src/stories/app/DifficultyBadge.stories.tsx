import { DifficultyBadge } from "@/components/scenarios/difficulty-badge";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * How hard a scenario is, and only the hardest one gets ink.
 *
 * A badge on every row says nothing — three levels all shouting is the same as
 * none of them shouting. So `easy` is muted, `medium` is plain, and only `hard`
 * takes the destructive colour.
 */
const meta = {
  title: "App/DifficultyBadge",
  component: DifficultyBadge,
  tags: ["autodocs"],
} satisfies Meta<typeof DifficultyBadge>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Levels: Story = {
  args: { difficulty: "easy" },
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <DifficultyBadge difficulty="easy" />
      <DifficultyBadge difficulty="medium" />
      <DifficultyBadge difficulty="hard" />
    </div>
  ),
};

/** In a row, which is the only place it appears. */
export const InAList: Story = {
  args: { difficulty: "hard" },
  render: () => (
    <ul className="flex w-96 flex-col gap-2">
      {(
        [
          ["Checkout fan-out", "easy"],
          ["Feed read path", "medium"],
          ["Ingest write path", "hard"],
        ] as const
      ).map(([title, difficulty]) => (
        <li
          key={title}
          className="flex items-center justify-between rounded-md border border-border bg-card px-3 py-2"
        >
          <span className="text-sm">{title}</span>
          <DifficultyBadge difficulty={difficulty} />
        </li>
      ))}
    </ul>
  ),
};
