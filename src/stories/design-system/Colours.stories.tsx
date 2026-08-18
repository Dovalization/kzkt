import { themeColour } from "@/render/theme";
import {
  backgroundTone,
  badgeLevelColour,
  borderTone,
  CURSOR_COLOURS,
  MODE_COLOUR,
  SEVERITY_COLOUR,
  STATUS_COLOUR,
  textTone,
  type Tone,
  TRACK_COLOUR,
} from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { Section, Tile } from "./scaffold";

import type { BadgeLevel } from "@/board/node-badges";
import type { Severity } from "@/registry/rule";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Every colour the app can paint, and the name each one answers to.
 *
 * `globals.css` holds the values, once — `shared/lib/colours.ts` says what they
 * MEAN, and the two halves of the app resolve a name their own way: the frame
 * wears a Tailwind class, `render/theme.ts` hands Pixi an integer. This page is
 * the picture of that arrangement, and it is assembled from the same exports
 * both halves use rather than from a list typed out here, so it cannot drift
 * from what ships.
 *
 * The hex under each swatch is read through `themeColour` — the very function
 * the board calls before it draws — so a token whose value changed in
 * `globals.css` changes here in the same reload, and a token that was DELETED
 * makes this page throw rather than quietly showing the wrong colour. That is
 * the same failure mode `themeColour` chose for the canvas, applied to its own
 * reference page.
 *
 * Two families sit side by side here and are not interchangeable. The semantic
 * tokens (`--background`, `--card`, `--destructive`) are shadcn's vocabulary,
 * shared with every primitive in `components/ui`. The `--canvas-*` family is
 * this app's own, and only Pixi reads it. Keeping them visibly apart is the
 * point: the label colours drifting into two ideas with one meaning is the
 * defect this whole arrangement was built to end.
 */
const meta = {
  title: "Design System/Colours",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * `#rrggbb` again, from the integer `themeColour` returns.
 *
 * Round-tripping rather than reading the custom property a second time: this is
 * the value Pixi will actually fill with, so a token the parser rejected could
 * not reach this page looking healthy.
 */
const hexOf = (token: string): string => `#${themeColour(token).toString(16).padStart(6, "0")}`;

/** A token that is only ever a fill — no class exists for it, so it is drawn as a raw swatch. */
function ValueSwatch({ token }: { token: string }) {
  return (
    <Tile name={token}>
      <div
        className="size-10 rounded-md border border-border"
        style={{ background: `var(--${token})` }}
      />
      <code className="text-2xs text-muted-foreground-subtle">{hexOf(token)}</code>
    </Tile>
  );
}

/**
 * A token in the `Tone` set, drawn through the class that paints it.
 *
 * `backgroundTone` rather than a `var()`, because that is how a component gets
 * this colour — if the variant were missing, this disc would be transparent and
 * the page would say so.
 */
function ToneSwatch({ tone, name }: { tone: Tone; name: string }) {
  return (
    <Tile name={name}>
      <div className={cn("size-10 rounded-full", backgroundTone({ tone }))} />
      <code className="text-2xs text-muted-foreground-subtle">{hexOf(tone)}</code>
    </Tile>
  );
}

/** Semantic pairs, shown as the foreground actually sitting on its background. */
function PairSwatch({ background, foreground }: { background: string; foreground: string }) {
  return (
    <div className="flex w-40 flex-col gap-1">
      <div
        className="flex h-16 items-center justify-center rounded-md border border-border"
        style={{ background: `var(--${background})`, color: `var(--${foreground})` }}
      >
        <span className="text-sm font-medium">Aa 128</span>
      </div>
      <code className="text-2xs text-muted-foreground">{background}</code>
      <code className="text-2xs text-muted-foreground-subtle">{foreground}</code>
    </div>
  );
}

const SEVERITIES: readonly Severity[] = ["error", "warn", "info"];
const BADGE_LEVELS: readonly BadgeLevel[] = ["down", "lost", "refused", "waiting", "quiet"];

/** What each rung of the ramp is telling the reader — `colours.ts` argues these at length. */
const STATUS_MEANING: Record<keyof typeof STATUS_COLOUR, string> = {
  idle: "nothing arriving",
  healthy: "keeping up",
  queueing: "requests waiting",
  shedding: "requests refused",
  saturated: "requests lost",
  down: "not a worse busy",
};

export const Tokens: Story = {
  render: () => (
    <div className="flex flex-col">
      <Section
        title="Surfaces and their foregrounds"
        hint="shadcn's vocabulary, shared with every primitive in components/ui. Each pair drawn as it is actually used — the foreground sitting on its own background."
      >
        <PairSwatch background="background" foreground="foreground" />
        <PairSwatch background="card" foreground="card-foreground" />
        <PairSwatch background="popover" foreground="popover-foreground" />
        <PairSwatch background="primary" foreground="primary-foreground" />
        <PairSwatch background="secondary" foreground="secondary-foreground" />
        <PairSwatch background="muted" foreground="muted-foreground" />
        <PairSwatch background="accent" foreground="accent-foreground" />
        <PairSwatch background="destructive" foreground="destructive-foreground" />
        <PairSwatch background="warning" foreground="warning-foreground" />
      </Section>

      <Section
        title="Text tiers"
        hint="Three, and the gap between the last two is deliberate — --muted-foreground carries prose that has to clear 4.5:1, --muted-foreground-subtle carries figures a reader scans rather than reads."
        stacked
      >
        <p className="text-sm text-foreground">--foreground · the thing you came to read</p>
        <p className="text-sm text-muted-foreground">
          --muted-foreground · labels, hints, and every eyebrow
        </p>
        <p className="text-sm text-muted-foreground-subtle">
          --muted-foreground-subtle · units, counts, and other second-order figures
        </p>
      </Section>

      <Section
        title="The status ramp"
        hint="Green through amber to red is the one encoding nobody has to be taught. `down` breaks it on purpose — violet, because it is a different kind of thing rather than the far end of busy."
      >
        {Object.entries(STATUS_COLOUR).map(([status, tone]) => (
          <Tile key={status} name={status}>
            <div className={cn("size-10 rounded-full", backgroundTone({ tone }))} />
            <code className="text-2xs text-muted-foreground-subtle">{hexOf(tone)}</code>
            <span className="text-center text-2xs text-muted-foreground-subtle">
              {STATUS_MEANING[status as keyof typeof STATUS_COLOUR]}
            </span>
          </Tile>
        ))}
      </Section>

      <Section
        title="Severity, and it is a subset"
        hint="A finding's level takes three rungs off the status ramp rather than a palette of its own — so an amber node and an amber finding are one colour. The glyph separates them, not the hue."
      >
        {SEVERITIES.map((severity) => (
          <ToneSwatch key={severity} tone={SEVERITY_COLOUR[severity]} name={severity} />
        ))}
      </Section>

      <Section
        title="Badge levels"
        hint="How bad a mark on a node is, which is what groups a run of badges. Same five colours again — one ramp inside the board, never four that have to agree."
      >
        {BADGE_LEVELS.map((level) => (
          <ToneSwatch key={level} tone={badgeLevelColour(level)} name={level} />
        ))}
      </Section>

      <Section
        title="Track, and edge mode"
        hint="A track carries how the traffic on it is FARING — a pipe has no health, the requests through it succeed or fail. An edge's mode disc is off the ramp entirely: async is a decision, not a fault."
      >
        {Object.entries(TRACK_COLOUR).map(([state, tone]) => (
          <ToneSwatch key={state} tone={tone} name={state} />
        ))}
        <ToneSwatch tone={MODE_COLOUR} name="edge mode" />
      </Section>

      <Section
        title="Cursors"
        hint="One per person in a room, assigned by connection so one person's two tabs differ. Not separated from the status ramp by hue and cannot be — what separates a cursor is that it moves, sits where no node is, and carries a name chip."
      >
        {CURSOR_COLOURS.map((tone, index) => (
          <ToneSwatch key={tone} tone={tone} name={`cursor ${index + 1}`} />
        ))}
      </Section>

      <Section
        title="The canvas family"
        hint="This app's own, and only Pixi reads them — render/theme.ts resolves each to the integer a Graphics fill wants. Kept visibly apart from the semantic tokens above because they are a different surface."
      >
        {CANVAS_TOKENS.map((token) => (
          <ValueSwatch key={token} token={token} />
        ))}
      </Section>

      <Section
        title="The three variants"
        hint="text-, bg- and border- cannot share one axis, so there are three. The axis is the TOKEN rather than a status, because four questions — how bad is this node, finding, track, badge — all answer with a position on one ramp."
        stacked
      >
        <div className="flex flex-wrap items-center gap-3">
          {(["status-healthy", "status-queueing", "status-saturated"] as const).map((tone) => (
            <div
              key={tone}
              className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2"
            >
              <span className={cn("font-mono text-sm", textTone({ tone }))}>textTone</span>
              <span className={cn("size-4 rounded-sm", backgroundTone({ tone }))} />
              <span className={cn("size-4 rounded-sm border-2", borderTone({ tone }))} />
              <code className="text-2xs text-muted-foreground-subtle">{tone}</code>
            </div>
          ))}
        </div>
      </Section>
    </div>
  ),
};

/**
 * Listed rather than derived, because `PALETTE`'s keys are the board's names for
 * these (`nodeFill`) and the tokens are the theme's (`canvas-node-fill`) — and
 * `themeColour` throws on any name this list gets wrong, which is the check that
 * keeps it honest without a second source to read from.
 */
const CANVAS_TOKENS = [
  "canvas-field",
  "canvas-grid-major",
  "canvas-grid-minor",
  "canvas-node-fill",
  "canvas-node-header",
  "canvas-node-stroke",
  "canvas-node-selected",
  "canvas-group-fill",
  "canvas-group-stroke",
  "canvas-marquee",
  "canvas-stepper-fill",
  "canvas-stepper-mark",
  "canvas-port-in",
  "canvas-port-out",
  "canvas-edge",
  "canvas-label",
  "canvas-label-dim",
  "canvas-meter-track",
  "canvas-gauge",
] as const;
