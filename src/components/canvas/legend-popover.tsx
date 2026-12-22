"use client";

import { type ReactNode, useState } from "react";

import { ChevronDown, CircleQuestionMark, Hourglass, RotateCwFadingClock, X } from "lucide-react";

import { FAILING_MEANING, STATUS_MEANING } from "@/board/node-badges";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SectionHeading } from "@/components/ui/section-heading";
import { Separator } from "@/components/ui/separator";
import { useKeyNames } from "@/components/ui/use-key-names";
import {
  BACKGROUND_TONE,
  MODE_COLOUR,
  SEVERITY_COLOUR,
  STATUS_COLOUR,
  TRACK_COLOUR,
} from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { STATUS_LABEL } from "./inspector/status";
import { WeaveSwatch } from "./weave-swatch";

import type { Tone } from "@/shared/lib/colours";
import type { LucideIcon } from "lucide-react";

/**
 * Everything the board draws that has to be learned rather than read off a label, plus the keyboard
 * shortcuts. A node's badges have no key here: their own hover teaches them, with the figure.
 */
interface ExplainedRowProps {
  marker: ReactNode;
  label: string;
  meaning: string;
}

export function LegendPopover() {
  const keys = useKeyNames();
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="Legend and shortcuts" />}
      >
        <CircleQuestionMark aria-hidden data-icon="inline-start" />
      </PopoverTrigger>
      <PopoverContent
        aria-label="Legend"
        align="end"
        sideOffset={8}
        className="max-h-(--available-height) w-72 overflow-y-auto"
      >
        {/*
          Each row opens IN PLACE rather than into a second floating panel.
          Hovering a row inside an already-open popover used to put a third
          surface on screen beside the second, which is a lot of chrome for one
          sentence — and it was the app's only hover-inside-a-click surface.
          Expanding here is the same disclosure the scenario brief and the
          request class panel use, and it stays open while a user looks at the board.
        */}
        <LegendSection title="Status">
          {STATUS_KEY.map((level) => (
            <ExplainedRow
              key={level}
              marker={<StatusDot tone={STATUS_COLOUR[level]} />}
              label={STATUS_LABEL[level]}
              meaning={STATUS_MEANING[level]}
            />
          ))}
          <ExplainedRow
            marker={<MarkDisc tone={STATUS_COLOUR.saturated} Icon={X} />}
            label="Failing"
            meaning={FAILING_MEANING}
          />
        </LegendSection>

        <Separator />

        <LegendSection title="Traffic">
          {/*
            ONE row, because there is one weave. Reads and writes rode two
            tracks with two densities until a single track replaced them; which
            kinds an edge carries is stated in words in its panel now.
          */}
          <LegendRow>
            <WeaveSwatch />
            <span className="text-muted-foreground">Moving</span>
          </LegendRow>
          <ExplainedRow
            marker={<WeaveSwatch tone={TRACK_COLOUR.degraded} />}
            label="Retrying"
            meaning="The caller makes more attempts on this edge than it gets requests. Its hover panel gives the factor."
          />
          <ExplainedRow
            marker={<WeaveSwatch tone={TRACK_COLOUR.failing} />}
            label="Losing requests"
            meaning="Some calls on this edge time out, and those requests get no answer. Its hover panel gives the share."
          />
        </LegendSection>

        <Separator />

        <LegendSection title="On an edge">
          <ExplainedRow
            marker={<MarkDisc tone={SEVERITY_COLOUR.error} Icon={X} />}
            label="Finding"
            meaning="A rule found a problem with this edge. The Issues panel and the edge's hover panel say what to change."
          />
          <ExplainedRow
            marker={<MarkDisc tone={MODE_COLOUR} Icon={RotateCwFadingClock} />}
            label="Asynchronous"
            meaning="The caller does not wait for this call."
          />
          <ExplainedRow
            marker={<MarkDisc tone={MODE_COLOUR} Icon={Hourglass} />}
            label="Awaited"
            meaning="Asynchronous, and the caller waits for the reply."
          />
        </LegendSection>

        <Separator />

        <LegendSection title="Shortcuts">
          <LegendRow>
            <span className="text-muted-foreground">Add a component</span>
            <KbdGroup className="ml-auto">
              <Kbd>{keys.primary}</Kbd>
              <Kbd>{keys.shift}</Kbd>
              <Kbd>P</Kbd>
            </KbdGroup>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Open the board menu</span>
            <KbdGroup className="ml-auto">
              <Kbd>{keys.shift}</Kbd>
              <Kbd>F10</Kbd>
            </KbdGroup>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Connect</span>
            <Kbd className="ml-auto">Drag from a dot</Kbd>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Marquee select</span>
            <Kbd className="ml-auto">Drag on open board</Kbd>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Pan</span>
            <Kbd className="ml-auto">Wheel</Kbd>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Zoom at the middle</span>
            <KbdGroup className="ml-auto">
              <Kbd>{keys.primary}</Kbd>
              <Kbd>+</Kbd>
              <Kbd>−</Kbd>
            </KbdGroup>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Zoom at the pointer</span>
            <KbdGroup className="ml-auto">
              <Kbd>{keys.primary}</Kbd>
              <Kbd>Wheel</Kbd>
            </KbdGroup>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Zoom on a trackpad</span>
            <Kbd className="ml-auto">Pinch</Kbd>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Undo</span>
            <KbdGroup className="ml-auto">
              <Kbd>{keys.primary}</Kbd>
              <Kbd>Z</Kbd>
            </KbdGroup>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Redo</span>
            <KbdGroup className="ml-auto">
              <Kbd>{keys.primary}</Kbd>
              <Kbd>{keys.shift}</Kbd>
              <Kbd>Z</Kbd>
            </KbdGroup>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Delete selection</span>
            <Kbd className="ml-auto">Delete</Kbd>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Add to selection</span>
            <KbdGroup className="ml-auto">
              <Kbd>{keys.shift}</Kbd>
              <Kbd>Click</Kbd>
            </KbdGroup>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">A setting&apos;s source, from its field</span>
            <Kbd className="ml-auto">Tab</Kbd>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Back to the field</span>
            <Kbd className="ml-auto">Esc</Kbd>
          </LegendRow>
        </LegendSection>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The ramp: the six colours `STATUS_COLOUR` declares, in the order it declares them.
 *
 * The words are `STATUS_LABEL`'s, which is the app's. The legend is the one place whose whole job is
 * decoding the rest of the interface, so it is the one place that cannot use its own vocabulary.
 *
 * A node's words, not an edge's. "retrying" names an attempt count that only exists on a track, and
 * `node-badges.ts` and `edge-badges.ts` are two modules for exactly that reason.
 */
const STATUS_KEY: (keyof typeof STATUS_COLOUR)[] = [
  "healthy",
  "queueing",
  "limited",
  "shedding",
  "saturated",
  "down",
  "idle",
];

function LegendSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 py-2 first:pt-0 last:pb-0">
      <SectionHeading className="cursor-default">{title}</SectionHeading>
      {children}
    </div>
  );
}

function LegendRow({ children }: { children: ReactNode }) {
  return <div className="flex cursor-default items-center gap-2 text-sm">{children}</div>;
}

function StatusDot({ tone }: { tone: Tone }) {
  return (
    <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", BACKGROUND_TONE[tone])} />
  );
}

/** A disc with a glyph knocked out of it, as the board draws a mark. */
function MarkDisc({ tone, Icon }: { tone: Tone; Icon: LucideIcon }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-3.5 shrink-0 items-center justify-center rounded-full text-background",
        BACKGROUND_TONE[tone],
      )}
    >
      <Icon className="size-2.5" strokeWidth={3} />
    </span>
  );
}

/** One mark, and the sentence behind it — on request, in place. */
function ExplainedRow({ marker, label, meaning }: ExplainedRowProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
        className="-mx-1 flex items-center gap-2 rounded-sm px-1 py-0.5 text-left text-sm transition-colors outline-none hover:bg-accent/40 focus-ring"
      >
        {marker}
        <span className="flex-1 text-muted-foreground">{label}</span>
        <ChevronDown
          aria-hidden
          className={cn(
            "size-3 shrink-0 text-muted-foreground transition-transform",
            !isOpen && "-rotate-90",
          )}
        />
      </button>

      {isOpen && (
        <p className="pt-1 pb-1.5 pl-4 text-xs leading-snug text-muted-foreground">{meaning}</p>
      )}
    </div>
  );
}
