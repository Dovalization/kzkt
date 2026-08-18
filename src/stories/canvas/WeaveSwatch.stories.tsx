import { WeaveSwatch } from "@/components/canvas/weave-swatch";

import { Section } from "../design-system/scaffold";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The dash pattern that tells a read from a write, at the size the legend
 * draws it.
 *
 * It is 34 pixels wide for both kinds — one full period of the READ dash — so
 * the two are directly comparable: a read is one long stroke with a gap, a
 * write is a run of short ones. The same two constants drive the tracks Pixi
 * draws on the board, imported from `render/flow-dashes` rather than restated,
 * so the legend cannot describe a pattern the canvas does not use.
 *
 * Colour comes from `currentColor`, which is why the last row works: the swatch
 * takes whatever `text-*` class its container wears.
 */
const meta = {
  title: "Canvas/WeaveSwatch",
  component: WeaveSwatch,
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta<typeof WeaveSwatch>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Kinds: Story = {
  // See Readout.stories.tsx — required props must be satisfied even when
  // `render` ignores them.
  args: { kind: "read" },
  render: () => (
    <div className="flex flex-col">
      <Section title="At size" hint="34px wide, 3px tall — exactly as the legend draws it." stacked>
        <div className="flex items-center gap-3 text-muted-foreground">
          <WeaveSwatch kind="read" />
          <span className="text-sm">Reads — one long dash</span>
        </div>
        <div className="flex items-center gap-3 text-muted-foreground">
          <WeaveSwatch kind="write" />
          <span className="text-sm">Writes — a run of short ones</span>
        </div>
      </Section>

      <Section
        title="Enlarged"
        hint="The same elements scaled up, since the density difference is the whole signal and 3px is not much to judge it by."
        stacked
      >
        <div className="flex items-center gap-4 text-muted-foreground">
          <span className="origin-left scale-[3]">
            <WeaveSwatch kind="read" />
          </span>
        </div>
        <div className="mt-6 flex items-center gap-4 text-muted-foreground">
          <span className="origin-left scale-[3]">
            <WeaveSwatch kind="write" />
          </span>
        </div>
      </Section>

      <Section
        title="It takes the colour around it"
        hint="`currentColor`, so a track drawn on a failing edge inherits the failure's colour without the swatch knowing anything about status."
        stacked
      >
        <div className="flex items-center gap-3 text-status-healthy">
          <WeaveSwatch kind="read" />
          <span className="text-sm">Healthy</span>
        </div>
        <div className="flex items-center gap-3 text-status-queueing">
          <WeaveSwatch kind="read" />
          <span className="text-sm">Degraded</span>
        </div>
        <div className="flex items-center gap-3 text-status-saturated">
          <WeaveSwatch kind="write" />
          <span className="text-sm">Failing</span>
        </div>
      </Section>
    </div>
  ),
};
