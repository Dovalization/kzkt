"use client";

import { type ReactNode, useState } from "react";

import { STATUS_LABEL } from "kzkt/simulation/status-label";
import {
  Activity,
  ChevronDown,
  CircleQuestionMark,
  FlagTriangleRight,
  Hourglass,
  RotateCwFadingClock,
  X,
} from "lucide-react";

import { STATUS_MEANING } from "@/board/node-badges";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { SourceLinks } from "@/components/ui/source-links";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { useKeyNames } from "@/components/ui/use-key-names";
import {
  BACKGROUND_TONE,
  MODE_COLOUR,
  SEVERITY_COLOUR,
  STATUS_COLOUR,
  TRACK_COLOUR,
} from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { EDGE_STATUS_LABEL } from "./inspector/status";
import { StatusIcon } from "./status-icon";
import { WeaveSwatch } from "./weave-swatch";

import type { Tone } from "@/shared/lib/colours";
import type { NodeStatus } from "kzkt/primitives";

/**
 * Everything the board draws that has to be learned rather than read off a label, plus the keyboard
 * shortcuts. A node's badges have no key here: their own hover teaches them, with the figure.
 */
const GLYPH_CLASS = "size-3";

interface ExplainedRowProps {
  marker: ReactNode;
  /** How wide the marks of this section stand, so that the sentence starts under the label. */
  markerColumn: string;
  label: string;
  meaning: string;
}

interface Shortcut {
  label: string;
  /** Each key or gesture, in the order it is pressed. */
  keys: readonly string[];
}

const MOVING_MEANING =
  "Traffic flows on this edge. It turns amber or red when retries or failures show.";
const STORM_RISK_MEANING =
  "A burst of traffic can start a retry storm on this edge, and it can last after the burst. It has the amber of Retrying. Its hover panel names it and gives the share of calls that fail in a storm.";
const STORM_MEANING =
  "Retries pile load onto a full target, so it refuses more calls and draws more retries. It has the red of Failing. Its hover panel names it and gives the share of calls that fail.";
const ERROR_MEANING = "A rule found a serious problem.";
const WARNING_MEANING = "A rule found a risk or a limit worth a look.";
const NOTE_MEANING = "Worth knowing. It may need no change.";

const NODE_COLUMN = "w-4.5";
const EDGE_COLUMN = "w-10";

const TAB_CLASS =
  "flex-1 justify-center rounded-md border-b-0 py-1.5 data-active:bg-background data-active:shadow-sm";

export function LegendPopover() {
  const keys = useKeyNames();
  const shortcutSections: readonly { title: string; shortcuts: readonly Shortcut[] }[] = [
    {
      title: "Board",
      shortcuts: [
        { label: "Add a component", keys: [keys.primary, keys.shift, "P"] },
        { label: "Open the board menu", keys: [keys.shift, "F10"] },
        { label: "Connect", keys: ["Drag from a dot"] },
        { label: "Select several", keys: ["Drag on open board"] },
        { label: "Add to selection", keys: [keys.shift, "Click"] },
        { label: "Duplicate", keys: [keys.primary, "D"] },
        { label: "Select all", keys: [keys.primary, "A"] },
        { label: "Bring to front", keys: ["]"] },
        { label: "Send to back", keys: ["["] },
        { label: "Delete selection", keys: [keys.remove] },
        { label: "Undo", keys: [keys.primary, "Z"] },
        { label: "Redo", keys: [keys.primary, keys.shift, "Z"] },
      ],
    },
    {
      title: "View",
      shortcuts: [
        { label: "Pan", keys: ["Wheel"] },
        { label: "Zoom", keys: [keys.primary, "Wheel"] },
        { label: "Zoom at the middle", keys: [keys.primary, "+", "−"] },
        { label: "Zoom on a trackpad", keys: ["Pinch"] },
      ],
    },
    {
      title: "Inspector",
      shortcuts: [
        { label: "From a field to its source", keys: ["Tab"] },
        { label: "Back to the field", keys: ["Esc"] },
      ],
    },
  ];

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Help" />}>
        <CircleQuestionMark aria-hidden data-icon="inline-start" />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="max-h-(--available-height) w-72 gap-0 overflow-hidden p-0 ring-border"
      >
        <PanelCardHeader>
          <PopoverTitle render={<PanelCardTitle />}>Help</PopoverTitle>
        </PanelCardHeader>
        {/*
          Tabs and not a segmented control: this changes which panel is on screen and chooses no
          value. An arrow key moves to the other tab and shows it, and Tab goes on into its rows.
        */}
        <Tabs defaultValue="marks" className="min-h-0">
          <TabsList
            activateOnFocus
            className="m-3 mb-1 shrink-0 rounded-md border border-input bg-muted/40 p-0.5"
          >
            <TabsTab value="marks" className={TAB_CLASS}>
              Marks
            </TabsTab>
            <TabsTab value="shortcuts" className={TAB_CLASS}>
              Shortcuts
            </TabsTab>
          </TabsList>

          {/*
            Each row opens IN PLACE rather than into a second floating panel, so it stays open
            while a user looks at the board.
          */}
          <TabsPanel value="marks" className="min-h-0 overflow-y-auto">
            <LegendSection title="Nodes">
              {STATUS_KEY.map((status) => (
                <ExplainedRow
                  markerColumn={NODE_COLUMN}
                  key={status}
                  marker={<StatusMark status={status} />}
                  label={STATUS_LABEL[status]}
                  meaning={STATUS_MEANING[status]}
                />
              ))}
            </LegendSection>

            <LegendSection title="Edges">
              <ExplainedRow
                markerColumn={EDGE_COLUMN}
                marker={
                  <EdgeMarker>
                    <WeaveSwatch />
                  </EdgeMarker>
                }
                label="Moving"
                meaning={MOVING_MEANING}
              />
              <ExplainedRow
                markerColumn={EDGE_COLUMN}
                marker={
                  <EdgeMarker>
                    <WeaveSwatch tone={TRACK_COLOUR.retrying} />
                  </EdgeMarker>
                }
                label={EDGE_STATUS_LABEL.retrying}
                meaning="The caller makes more attempts on this edge than it gets requests. Its hover panel gives the factor."
              />
              <ExplainedRow
                markerColumn={EDGE_COLUMN}
                marker={
                  <EdgeMarker>
                    <WeaveSwatch tone={TRACK_COLOUR["storm-can-start"]} />
                  </EdgeMarker>
                }
                label={EDGE_STATUS_LABEL["storm-can-start"]}
                meaning={STORM_RISK_MEANING}
              />
              <ExplainedRow
                markerColumn={EDGE_COLUMN}
                marker={
                  <EdgeMarker>
                    <WeaveSwatch tone={TRACK_COLOUR.failing} />
                  </EdgeMarker>
                }
                label={EDGE_STATUS_LABEL.failing}
                meaning="At least 1% of the calls on this edge fail. Its hover panel gives the share."
              />
              <ExplainedRow
                markerColumn={EDGE_COLUMN}
                marker={
                  <EdgeMarker>
                    <WeaveSwatch tone={TRACK_COLOUR["retry-storm"]} />
                  </EdgeMarker>
                }
                label={EDGE_STATUS_LABEL["retry-storm"]}
                meaning={STORM_MEANING}
              />
              <ExplainedRow
                markerColumn={EDGE_COLUMN}
                marker={
                  <EdgeMarker>
                    <MarkDisc tone={MODE_COLOUR}>
                      <RotateCwFadingClock className={GLYPH_CLASS} strokeWidth={3} />
                    </MarkDisc>
                  </EdgeMarker>
                }
                label="Asynchronous"
                meaning="The caller does not wait for this call."
              />
              <ExplainedRow
                markerColumn={EDGE_COLUMN}
                marker={
                  <EdgeMarker>
                    <MarkDisc tone={MODE_COLOUR}>
                      <Hourglass className={GLYPH_CLASS} strokeWidth={3} />
                    </MarkDisc>
                  </EdgeMarker>
                }
                label="Awaited"
                meaning="Asynchronous, and the caller waits for a reply."
              />
            </LegendSection>

            <LegendSection title="Issues">
              <ExplainedRow
                markerColumn={NODE_COLUMN}
                marker={
                  <MarkDisc tone={SEVERITY_COLOUR.error}>
                    <X className={GLYPH_CLASS} strokeWidth={3} />
                  </MarkDisc>
                }
                label="Error"
                meaning={ERROR_MEANING}
              />
              <ExplainedRow
                markerColumn={NODE_COLUMN}
                marker={
                  <MarkDisc tone={SEVERITY_COLOUR.warn}>
                    <WarningGlyph />
                  </MarkDisc>
                }
                label="Warning"
                meaning={WARNING_MEANING}
              />
              <ExplainedRow
                markerColumn={NODE_COLUMN}
                marker={
                  <MarkDisc tone={SEVERITY_COLOUR.info}>
                    <FlagTriangleRight className={GLYPH_CLASS} strokeWidth={3} />
                  </MarkDisc>
                }
                label="Note"
                meaning={NOTE_MEANING}
              />
            </LegendSection>
          </TabsPanel>

          <TabsPanel value="shortcuts" className="min-h-0 overflow-y-auto">
            {shortcutSections.map(({ title, shortcuts }) => (
              <LegendSection key={title} title={title}>
                {shortcuts.map((shortcut) => (
                  <ShortcutRow key={shortcut.label} {...shortcut} />
                ))}
              </LegendSection>
            ))}
          </TabsPanel>
        </Tabs>
        <SourceLinks className="shrink-0 flex-col border-t border-border p-3 text-xs text-muted-foreground" />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The ramp: the six colours `STATUS_COLOUR` declares, in the order it declares them.
 *
 * The words are `STATUS_LABEL`'s, the ones the app says. The legend is the one place whose whole job is
 * decoding the rest of the interface, so it is the one place that cannot use its own vocabulary.
 *
 * A node's words, not an edge's. "retrying" names an attempt count that only exists on a track, and
 * `node-badges.ts` and `edge-badges.ts` are two modules for exactly that reason.
 */
const STATUS_KEY: NodeStatus[] = [
  "healthy",
  "queueing",
  "limited",
  "shedding",
  "saturated",
  "retry-storm",
  "down",
  "idle",
  "failing",
  "unconverged",
];

function LegendSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 border-b border-border p-3 last:border-b-0">
      <h3 className="cursor-default font-semibold">{title}</h3>
      {children}
    </div>
  );
}

function LegendRow({ children }: { children: ReactNode }) {
  return <div className="flex cursor-default items-center gap-2 text-sm">{children}</div>;
}

function ShortcutRow({ label, keys }: Shortcut) {
  return (
    <LegendRow>
      <span className="text-muted-foreground">{label}</span>
      <KbdGroup className="ml-auto">
        {keys.map((key) => (
          <Kbd key={key}>{key}</Kbd>
        ))}
      </KbdGroup>
    </LegendRow>
  );
}

/** A healthy node and one with no traffic have no disc on the board, and so none here. */
function StatusMark({ status }: { status: NodeStatus }) {
  if (status === "healthy") {
    return <Activity aria-hidden className="size-4.5 shrink-0 p-px text-muted-foreground" />;
  }
  if (status === "idle") {
    return (
      <StatusIcon
        aria-hidden
        status={status}
        className="size-4.5 shrink-0 p-px text-muted-foreground"
      />
    );
  }

  if (status === "failing" || status === "unconverged") {
    return (
      <MarkDisc tone={STATUS_COLOUR[status]}>
        <X className={GLYPH_CLASS} strokeWidth={3} />
      </MarkDisc>
    );
  }

  return (
    <MarkDisc tone={STATUS_COLOUR[status]}>
      <StatusIcon status={status} className={GLYPH_CLASS} strokeWidth={2.5} />
    </MarkDisc>
  );
}

/** A disc with a glyph knocked out of it, as the board draws a mark. */
function MarkDisc({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-4.5 shrink-0 items-center justify-center rounded-full text-background",
        BACKGROUND_TONE[tone],
      )}
    >
      {children}
    </span>
  );
}

/** The mark of a warning on the board: its "!" alone, on the whole disc. */
function WarningGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.9}
      strokeLinecap="round"
      className="size-full"
    >
      <path d="M12 5.6v7.6" />
      <circle cx={12} cy={18} r={0.3} />
    </svg>
  );
}

/** As wide as a weave, so that a disc stands under the middle of the weaves. */
function EdgeMarker({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="flex w-10 shrink-0 items-center justify-center">
      {children}
    </span>
  );
}

/** One mark, and the sentence behind it — on request, in place. */
function ExplainedRow({ marker, markerColumn, label, meaning }: ExplainedRowProps) {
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
        <div className="flex gap-2">
          <span aria-hidden className={cn("shrink-0", markerColumn)} />
          <p className="pt-1 pb-1.5 text-xs leading-snug text-muted-foreground">{meaning}</p>
        </div>
      )}
    </div>
  );
}
