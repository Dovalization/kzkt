import { TEXT_SIZE } from "@/render/theme";

import { Section } from "./scaffold";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactNode } from "react";

/**
 * The two families, the sizes they are set at, and the one rule that decides
 * which of them a given string belongs to.
 *
 * **Schibsted Grotesk carries what a person wrote. Martian Mono carries
 * everything the system produced.** That is the whole allocation, and it is
 * narrower than "figures are mono": a node's name is mono because the board
 * produced the card it sits on, and a rule's explanatory sentence is sans
 * because somebody composed it. Two families is the cap — `layout.tsx` declares
 * both and nothing else.
 *
 * This page exists because the standard was implemented and never written down.
 * The sizes and weights below were read off the app rather than proposed for
 * it: the counts in each hint are the real number of call sites at the time of
 * writing, so a tier nobody uses is visible as one, and so is a tier that has
 * quietly become the default.
 */
const meta = {
  title: "Design System/Typography",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const SPECIMEN = "Requests queue at the write leader";

/** A row naming the class that produced it, with the class itself alongside. */
function Row({
  className,
  note,
  children,
}: {
  className: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-border/50 py-2">
      <span className={className}>{children}</span>
      <span className="shrink-0 text-right">
        <code className="font-mono text-2xs text-muted-foreground-subtle">{className}</code>
        <span className="block text-2xs text-muted-foreground-subtle">{note}</span>
      </span>
    </div>
  );
}

export const Scale: Story = {
  render: () => (
    <div className="flex flex-col">
      <Section
        title="The two families"
        hint="Schibsted Grotesk for what a person wrote, Martian Mono for what the system produced. Not `figures are mono` — a node's NAME is mono too, because the board produced the card it sits on."
        stacked
      >
        <p className="font-sans text-base text-foreground">
          Schibsted Grotesk · {SPECIMEN} · 0123456789
        </p>
        <p className="font-mono text-base text-foreground">
          Martian Mono · {SPECIMEN} · 0123456789
        </p>
      </Section>

      <Section
        title="Size"
        hint="text-sm is the body of this app, not a small variant of it — 143 call sites against 27 for text-base. Reading it as `small` is what produced the 10–13px sprawl that --text-2xs closed."
        stacked
      >
        <Row className="text-2xl text-foreground" note="page titles only, ×2">
          {SPECIMEN}
        </Row>
        <Row className="text-xl text-foreground" note="section headings, ×5">
          {SPECIMEN}
        </Row>
        <Row className="text-lg text-foreground" note="rare, ×2">
          {SPECIMEN}
        </Row>
        <Row className="text-base text-foreground" note="prose that is read, ×27">
          {SPECIMEN}
        </Row>
        <Row className="text-sm text-foreground" note="the body of the app, ×143">
          {SPECIMEN}
        </Row>
        <Row className="text-xs text-foreground" note="hints and captions, ×28">
          {SPECIMEN}
        </Row>
        <Row className="text-2xs text-foreground" note="avatar initials in a 24px disc, ×3">
          {SPECIMEN}
        </Row>
      </Section>

      <Section
        title="Weight"
        hint="Two for the sans — 400 and 500 — because that is what the app asks for. 600 was declared and then requested by nothing once the four canvas tooltip titles joined the frame at font-medium, and a face nobody renders is a download nobody needed. Mono adds 700 for the wordmark and the whole board."
        stacked
      >
        <Row className="text-sm font-normal text-foreground" note="the default, ×1 explicit">
          {SPECIMEN}
        </Row>
        <Row
          className="text-sm font-medium text-foreground"
          note="labels, headings and titles, ×30"
        >
          {SPECIMEN}
        </Row>
        <Row
          className="font-mono text-sm font-bold text-foreground"
          note="mono only — wordmark and node names, ×2"
        >
          {SPECIMEN}
        </Row>
      </Section>

      <Section
        title="The eyebrow"
        hint="One combination, used 18 times and varying only in truncation — a panel heading that names a region rather than saying something. All caps earns its place here and nowhere else."
        stacked
      >
        <span className="text-sm tracking-wide text-muted-foreground uppercase">Capacity</span>
        <code className="font-mono text-2xs text-muted-foreground-subtle">
          text-sm tracking-wide text-muted-foreground uppercase
        </code>
      </Section>

      <Section
        title="Tracking"
        hint="Left alone everywhere except two: the eyebrow opens up, and the wordmark closes until the glyphs touch. Martian Mono is wide by default, which is what makes the negative value legible rather than cramped."
        stacked
      >
        <Row
          className="font-mono text-2xl font-bold tracking-[-0.1em] text-foreground"
          note="the wordmark, and only it"
        >
          KZKT
        </Row>
        <Row
          className="text-sm tracking-wide text-muted-foreground uppercase"
          note="every eyebrow, ×20"
        >
          Capacity
        </Row>
        <Row className="text-sm text-foreground" note="everything else">
          {SPECIMEN}
        </Row>
      </Section>

      <Section
        title="Colour"
        hint="Three tiers, and the gap between the last two is deliberate. --muted-foreground clears 4.5:1 because it carries sentences; --muted-foreground-subtle sits below it and carries figures a reader scans."
        stacked
      >
        <Row className="text-sm text-foreground" note="the thing you came to read">
          {SPECIMEN}
        </Row>
        <Row className="text-sm text-muted-foreground" note="labels, hints, eyebrows">
          {SPECIMEN}
        </Row>
        <Row className="text-sm text-muted-foreground-subtle" note="units and second-order figures">
          {SPECIMEN}
        </Row>
        <Row className="text-sm text-destructive" note="a value that is a consequence">
          {SPECIMEN}
        </Row>
      </Section>

      <Section
        title="What the board draws at"
        hint="Pixi takes a number, not a class, so these are the sizes render/ passes to a TextStyle. Read from TEXT_SIZE rather than copied, so tuning one moves this page with it. Deliberately off the frame's steps: a card is 192×120 with five rows in it, so what governs these is how much fits."
        stacked
      >
        <div className="flex flex-wrap gap-6">
          {BOARD_SIZES.map(({ px, what, weight }) => (
            <div key={`${px}-${what}`} className="flex flex-col gap-1">
              <span
                className="font-mono text-canvas-label"
                style={{ fontSize: `${px}px`, fontWeight: weight }}
              >
                Replicas
              </span>
              <code className="text-2xs text-muted-foreground-subtle">
                {px}px {weight === 700 ? "bold" : "regular"} · {what}
              </code>
            </div>
          ))}
        </div>
      </Section>
    </div>
  ),
};

/**
 * Sizes from `render/theme.ts`; the weights beside them are each call site's,
 * since a `TextStyle` sets weight per use and there is no token for that.
 */
const BOARD_SIZES = [
  { px: TEXT_SIZE.nodeName, weight: 700, what: "node name" },
  { px: TEXT_SIZE.nodeName, weight: 400, what: "replica count" },
  { px: TEXT_SIZE.nodeRow, weight: 700, what: "first figure label" },
  { px: TEXT_SIZE.nodeRow, weight: 400, what: "figure label and value" },
  { px: TEXT_SIZE.nodeMeter, weight: 400, what: "usage meter" },
  { px: TEXT_SIZE.cursorChip, weight: 700, what: "cursor chip" },
  { px: TEXT_SIZE.holderInitials, weight: 700, what: "lock holder initials" },
] as const;
