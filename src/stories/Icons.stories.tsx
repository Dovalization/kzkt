import { Activity, CircleHelp, Eye, Pencil } from "lucide-react";

import {
  asyncIcon,
  BY_ARCHETYPE,
  BY_STATUS,
  FIGURE_ICON,
  findingIcon,
  statusBadgeIconFor,
} from "@/render/type-icons";
import {
  backgroundTone,
  badgeLevelColour,
  MODE_COLOUR,
  SEVERITY_COLOUR,
  STATUS_COLOUR,
  type Tone,
} from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { IconNode, ResolvedIcon } from "@/render/type-icons";
import type { NodeStatus } from "@/shared/lib/primitives";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ComponentType, JSX, ReactNode } from "react";

/**
 * Every icon the board draws, side by side — the raw lucide geometry
 * `type-icons.ts` hands `Graphics.svg()`, plus the handful of `lucide-react`
 * components used only in the frame (`Eye`, `Pencil`, `CircleHelp`,
 * `Activity`).
 *
 * Plain `<svg>`, not Pixi: an `IconNode` is `[tag, attrs][]`, the exact shape
 * `Graphics.svg()` consumes after serialising it to markup — rendering the
 * same array as React elements here is the same geometry through a different
 * host, not a second implementation to keep in step.
 *
 * Pulled from the SAME exports the board itself resolves icons from
 * (`BY_ARCHETYPE`, `BY_STATUS`, `FIGURE_ICON`, `findingIcon`, `asyncIcon`,
 * `statusBadgeIconFor`) rather than a hand-copied second list, so this page
 * cannot drift from what actually ships.
 *
 * Badge tiles reproduce the real two-layer look — a coloured disc with the
 * icon's stroke on top — using the colour a disc would actually carry for
 * that status, severity or level.
 */
const meta = {
  title: "Design System/Icons",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** The colour a card draws a figure's glyph in, as the class that paints it. */
const LABEL_TONE = "text-canvas-label-dim";

function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 pb-10">
      <div>
        <h2 className="text-sm font-medium text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <div className="flex flex-wrap gap-3">{children}</div>
    </section>
  );
}

function Tile({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex w-28 flex-col items-center gap-2 rounded-lg border border-border bg-card p-4">
      {children}
      <span className="text-center text-xs text-muted-foreground">{name}</span>
    </div>
  );
}

/** A raw lucide `[tag, attrs][]`, rendered exactly as `Graphics.svg()` draws it. */
function LucideIcon({
  node,
  className,
  strokeWidth,
  size = 28,
}: {
  node: IconNode;
  /** A `text-*` class. The stroke follows it, so the colour arrives like any other. */
  className?: string | undefined;
  strokeWidth?: number | undefined;
  size?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      // `currentColor` is what lets a class paint an SVG: the stroke follows
      // the element's own colour, so this takes a `text-*` class like anything
      // else instead of a value threaded down as a prop.
      stroke="currentColor"
      className={className}
      strokeWidth={strokeWidth ?? 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {node.map(([tag, attrs], index) => {
        const Tag = tag as keyof JSX.IntrinsicElements;
        return <Tag key={index} {...attrs} />;
      })}
    </svg>
  );
}

function IconTile({ name, node, tone }: { name: string; node: IconNode; tone: string }) {
  return (
    <Tile name={name}>
      <LucideIcon node={node} className={tone} />
    </Tile>
  );
}

/** Tailwind's `size-10`, in px — the disc `BadgeTile` draws. */
const BADGE_DISC_SIZE = 40;

/**
 * How much of the disc the icon fills on this page. Bigger than the real
 * `STATUS_BADGE_GLYPH_RATIO` on purpose — this is a full-size reference tile,
 * not a packed badge row, and has none of the overlap that ratio is capped for.
 */
const TILE_GLYPH_RATIO = 0.65;

/** The disc-plus-stroke treatment `graph-layer.ts` and `edge-layer.ts` draw. Takes the
 *  resolved icon rather than a bare node so its own `strokeWidth` carries through. */
function BadgeTile({
  name,
  icon,
  tone,
}: {
  name: string;
  icon: ResolvedIcon;
  /** The token this disc is filled from, as a `backgroundTone` variant. */
  tone: Tone;
}) {
  return (
    <Tile name={name}>
      <div
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-full",
          backgroundTone({ tone }),
        )}
      >
        <LucideIcon
          node={icon.node}
          className="text-destructive-foreground"
          strokeWidth={icon.strokeWidth}
          size={BADGE_DISC_SIZE * TILE_GLYPH_RATIO}
        />
      </div>
    </Tile>
  );
}

function FrameIconTile({
  name,
  Icon,
}: {
  name: string;
  Icon: ComponentType<{ className?: string }>;
}) {
  return (
    <Tile name={name}>
      <Icon className="size-7 text-foreground" />
    </Tile>
  );
}

export const AllIcons: Story = {
  render: () => {
    const failingFallback = statusBadgeIconFor({
      label: "failing",
      status: "healthy",
      isFailing: true,
    });

    return (
      <div className="flex flex-col">
        <Section
          title="Archetypes"
          hint="A node's type icon, on the card face — --canvas-label-dim."
        >
          {Object.entries(BY_ARCHETYPE).map(([archetype, icon]) => (
            <IconTile key={archetype} name={archetype} node={icon.node} tone={LABEL_TONE} />
          ))}
        </Section>

        <Section
          title="Figures"
          hint="Body-row and fault-badge icons — --canvas-label-dim on the card."
        >
          {Object.entries(FIGURE_ICON).map(([label, node]) => (
            <IconTile key={label} name={label} node={node} tone={LABEL_TONE} />
          ))}
        </Section>

        <Section title="Status badges" hint="Knocked out of a disc coloured by STATUS_COLOUR.">
          {Object.keys(BY_STATUS).map((status) => {
            const icon = statusBadgeIconFor({ label: status, status: status as NodeStatus });
            if (!icon) return null;

            return (
              <BadgeTile
                key={status}
                name={status}
                icon={icon}
                tone={STATUS_COLOUR[status as keyof typeof STATUS_COLOUR]}
              />
            );
          })}
        </Section>

        <Section
          title="Findings"
          hint="A shape per severity, ranked by ink — SEVERITY_COLOUR carries the rest."
        >
          {(["error", "warn", "info"] as const).map((severity) => (
            <BadgeTile
              key={severity}
              name={severity}
              icon={findingIcon(severity)}
              tone={SEVERITY_COLOUR[severity]}
            />
          ))}
          {failingFallback && (
            <BadgeTile
              name="failing (no matching status)"
              icon={failingFallback}
              tone={badgeLevelColour("lost")}
            />
          )}
        </Section>

        <Section
          title="Edge mode"
          hint="Drawn only when the mode is async — MODE_COLOUR, off the severity ramp."
        >
          <BadgeTile name="async" icon={asyncIcon()} tone={MODE_COLOUR} />
        </Section>

        <Section title="Frame only" hint="Real lucide-react components, never drawn on the canvas.">
          <FrameIconTile name="read" Icon={Eye} />
          <FrameIconTile name="write" Icon={Pencil} />
          <FrameIconTile name="total rps" Icon={Activity} />
          <FrameIconTile name="legend" Icon={CircleHelp} />
        </Section>
      </div>
    );
  },
};
