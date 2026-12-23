import { buildStarterDesign } from "kzkt/design/new-design";
import { buildScenarioRegistry } from "kzkt/registry/loader";
import { expect } from "storybook/test";

import { DesignMiniature } from "@/components/workspace/design-miniature";
import { cn } from "@/shared/utils/cn";

import type { MiniatureVariant } from "@/board/miniature";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Design } from "kzkt/design/design";

/**
 * A design drawn small for a list of designs: the row's 66 × 40, the same row on hover at
 * 98 × 59, and the preview at 380 × 228 with the names. The starters are the corpus's own.
 */
const meta = {
  title: "App/DesignMiniature",
  component: DesignMiniature,
  tags: ["autodocs"],
} satisfies Meta<typeof DesignMiniature>;

export default meta;

type Story = StoryObj<typeof meta>;

const STARTERS = [...buildScenarioRegistry().values()]
  .filter((scenario) => scenario.starter !== undefined)
  .map(buildStarterDesign);
const SHOWN = STARTERS.slice(0, 3);
const [FIRST] = SHOWN;
if (!FIRST) throw new Error("The corpus has a starter.");

interface MiniatureSize {
  name: string;
  className: string;
  variant: MiniatureVariant;
}

const SIZES: MiniatureSize[] = [
  { name: "row", className: "h-10 w-[66px] rounded-md", variant: "thumbnail" },
  { name: "row on hover", className: "h-[59px] w-[98px] rounded-md", variant: "thumbnail" },
  { name: "preview", className: "h-[228px] w-[380px] rounded-lg", variant: "preview" },
];

interface MiniatureFrameProps {
  design: Design;
  size: MiniatureSize;
}

interface StarterRowProps {
  design: Design;
}

/** Three starters at the three sizes. The positions are the same at each size. */
export const ThreeStarters: Story = {
  args: { design: FIRST, variant: "preview" },
  render: () => (
    <div className="flex flex-col gap-8 p-6">
      {SHOWN.map((design) => (
        <StarterRow key={design.title} design={design} />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const rows = [...canvasElement.querySelectorAll("section")];
    await expect(rows).toHaveLength(3);

    rows.forEach((row) => {
      const drawings = [...row.querySelectorAll("[data-slot=design-miniature]")];
      const positions = drawings.map((drawing) =>
        [...drawing.querySelectorAll("g[transform]")]
          .map((crest) => crest.getAttribute("transform"))
          .join(" "),
      );
      const [row66, , preview] = drawings;

      expect(drawings).toHaveLength(3);
      expect(new Set(positions).size).toBe(1);
      expect(row66?.querySelectorAll("text")).toHaveLength(0);
      expect(row66?.querySelector("path[stroke-dasharray]")).toBeNull();
      expect(preview?.querySelectorAll("text").length).toBeGreaterThan(0);
      expect(preview?.querySelector("path[stroke-dasharray]")).not.toBeNull();
    });
  },
};

/** A design with no nodes: the ground and the grid, and nothing on them. */
export const Empty: Story = {
  args: { design: { title: "Empty", nodes: [], edges: [] }, variant: "preview" },
  render: (args) => (
    <figure className="h-[228px] w-[380px] overflow-hidden rounded-lg border border-foreground/15">
      <DesignMiniature {...args} />
    </figure>
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll("circle")).toHaveLength(0);
  },
};

function MiniatureFrame({ design, size }: MiniatureFrameProps) {
  return (
    <figure
      data-size={size.name}
      className={cn("shrink-0 overflow-hidden border border-foreground/15", size.className)}
    >
      <DesignMiniature design={design} variant={size.variant} />
    </figure>
  );
}

function StarterRow({ design }: StarterRowProps) {
  return (
    <section aria-label={design.title} className="flex items-start gap-6">
      {SIZES.map((size) => (
        <MiniatureFrame key={size.name} design={design} size={size} />
      ))}
      <p className="w-40 text-sm text-muted-foreground">{design.title}</p>
    </section>
  );
}
