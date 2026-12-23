import { TrendingUp } from "lucide-react";
import { expect } from "storybook/test";

import { StatusIcon } from "@/components/canvas/status-icon";
import { FromTo } from "@/components/ui/arrow-to";
import { SOFT_FIGURE_ICON } from "@/components/ui/icons";
import { LoadBar } from "@/components/ui/load-bar";
import {
  PanelCard,
  PanelCardBody,
  PanelCardFigure,
  PanelCardFooter,
  PanelCardHeader,
  PanelCardRow,
  PanelCardRows,
  PanelCardSection,
  PanelCardTitle,
  PanelFigure,
  PanelNote,
  PanelTag,
} from "@/components/ui/panel";

import { Section } from "./scaffold";

import type { Tone } from "@/shared/lib/colours";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ReactElement } from "react";

/**
 * The three shapes of everything that floats (UI.md §8): a card with a title bar, a note and a tag.
 * Menus and dialogs are not among them. The content here is made up, and each tone is the tone of a
 * status on the board.
 */
const meta = {
  title: "Design System/Floating panels",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** A figure in the bar is the figure of the title. A toned bar has the icon of its status. */
const TONES: readonly { tone: Tone; icon: ReactElement; title: string; figure: string }[] = [
  {
    tone: "status-idle",
    icon: <TrendingUp aria-hidden />,
    title: "If traffic grows",
    figure: "≥16×",
  },
  {
    tone: "warning",
    icon: <StatusIcon aria-hidden severity="warn" />,
    title: "Retries",
    figure: "2.1×",
  },
  {
    tone: "status-shedding",
    icon: <StatusIcon aria-hidden status="queueing" />,
    title: "Offered",
    figure: "3.0k rps",
  },
  {
    tone: "status-saturated",
    icon: <StatusIcon aria-hidden label="errors" />,
    title: "Errors",
    figure: "28%",
  },
  {
    tone: "status-down",
    icon: <StatusIcon aria-hidden status="down" />,
    title: "Errors",
    figure: "100%",
  },
];

const METERS = [
  {
    tone: "status-shedding",
    status: "queueing",
    title: "Pool exhausted",
    reading: "3.0k / 12k rps",
    utilisation: 0.25,
  },
  {
    tone: "status-shedding",
    status: "shedding",
    title: "Shedding",
    reading: "11.6k / 12k rps",
    utilisation: 0.97,
  },
  {
    tone: "status-saturated",
    status: "saturated",
    title: "Saturated",
    reading: "15k / 12k rps",
    utilisation: 1.25,
  },
] as const;

export const Cards: Story = {
  render: () => (
    <Section title="Card" hint="A title bar, rows or text, sections, and a foot that says why">
      {TONES.map(({ tone, icon, title, figure }) => (
        <PanelCard key={tone} width="narrow">
          <PanelCardHeader tone={tone} icon={icon}>
            <PanelCardTitle>{title}</PanelCardTitle>
            <PanelCardFigure>{figure}</PanelCardFigure>
          </PanelCardHeader>
          <PanelCardBody>
            <PanelCardRows>
              <PanelCardRow label="Holds at">
                <PanelFigure>2.25×</PanelFigure>
              </PanelCardRow>
              <PanelCardRow label="What happens">Concurrency limit</PanelCardRow>
            </PanelCardRows>
            <PanelCardSection heading="Whole design">
              <PanelCardRows>
                <PanelCardRow label="Errors">
                  <PanelFigure>24%</PanelFigure>
                </PanelCardRow>
              </PanelCardRows>
            </PanelCardSection>
          </PanelCardBody>
          <PanelCardFooter>The concurrency limit is reached first.</PanelCardFooter>
        </PanelCard>
      ))}
      <PanelCard width="narrow" className="self-start">
        <PanelCardHeader>
          <PanelCardTitle>Concurrency per replica</PanelCardTitle>
        </PanelCardHeader>
        <PanelCardBody>Max in-flight requests per replica.</PanelCardBody>
        <PanelCardFooter icon={<SOFT_FIGURE_ICON aria-hidden />}>
          Rule of thumb. Practitioner experience. Good enough to reason with, not to size on.
        </PanelCardFooter>
      </PanelCard>
    </Section>
  ),
};

/** The node's meter stands directly under the title bar, from edge to edge. */
export const WithTheLoadBar: Story = {
  render: () => (
    <Section title="Card with the load bar" hint="The meter of the node, under the title bar">
      {METERS.map(({ tone, status, title, reading, utilisation }) => (
        <PanelCard key={status} width="narrow">
          <PanelCardHeader tone={tone} icon={<StatusIcon aria-hidden status={status} />}>
            <PanelCardTitle>{title}</PanelCardTitle>
          </PanelCardHeader>
          <LoadBar reading={reading} utilisation={utilisation} status={status} shedAbove={0.95} />
          <PanelCardBody>
            <PanelCardRows>
              <PanelCardRow label="Utilisation">
                <PanelFigure>{Math.round(utilisation * 100)}%</PanelFigure>
              </PanelCardRow>
            </PanelCardRows>
          </PanelCardBody>
        </PanelCard>
      ))}
    </Section>
  ),
};

/** In the card of a node link the meter is shorter, and no one passes it a size. */
export const LoadBarInACard: Story = {
  render: () => (
    <div data-size="card" className="w-72">
      <LoadBar reading="3.0k / 12k rps" utilisation={0.25} status="queueing" shedAbove={0.95} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector('[data-slot="load-bar"]');

    await expect(bar?.clientHeight).toBe(16);
  },
};

/** The title of an edge wraps after its arrow. Here it is as narrow as it can be. */
export const EdgeTitle: Story = {
  render: () => (
    <PanelCard width="narrow">
      <PanelCardHeader>
        <PanelCardTitle className="w-min">
          <FromTo from="Telemetry firehose" to="Threshold alerts" />
        </PanelCardTitle>
      </PanelCardHeader>
    </PanelCard>
  ),
  play: async ({ canvasElement }) => {
    const title = canvasElement.querySelector('[data-slot="panel-card-title"]');
    const arrow = title?.querySelector("svg");

    const titleLeft = title?.getBoundingClientRect().left ?? 0;

    await expect(arrow?.getBoundingClientRect().left).toBeGreaterThan(titleLeft + 1);
  },
};

const CARRIED = [
  { readRps: 6200, writeRps: 3400 },
  { readRps: 9100, writeRps: 58 },
  { readRps: 58, writeRps: 9100 },
  { readRps: 0, writeRps: 684 },
  { readRps: 2300, writeRps: 0 },
] as const;

/** What an edge carries, in the place of the meter. The smallest part here is under 1%. */
export const CarriedBars: Story = {
  render: () => (
    <div data-size="card" className="flex w-72 flex-col gap-2">
      {CARRIED.map(({ readRps, writeRps }) => (
        <LoadBar
          key={`${String(readRps)}-${String(writeRps)}`}
          readRps={readRps}
          writeRps={writeRps}
        />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const parts = [...canvasElement.querySelectorAll('[data-slot="load-bar-part"]')];
    const widths = parts.map((part) => part.getBoundingClientRect().width);

    await expect(Math.min(...widths)).toBeGreaterThanOrEqual(3);
  },
};

export const NotesAndTags: Story = {
  render: () => (
    <div className="flex flex-col">
      <Section title="Note" hint="A few sentences, with no title bar">
        <PanelNote>
          The slider multiplies this rate. The slider and the request classes are one control.
        </PanelNote>
      </Section>
      <Section title="Tag" hint="One line: the name of a control or of a mark">
        <PanelTag>Arrange by flow</PanelTag>
        <PanelTag>
          <PanelFigure className="text-status-shedding">2.5×</PanelFigure> Checkout API
        </PanelTag>
      </Section>
    </div>
  ),
};
