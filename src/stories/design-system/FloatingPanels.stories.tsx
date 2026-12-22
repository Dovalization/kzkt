import { Gauge } from "lucide-react";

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

/** A figure in the bar is the figure of the title. */
const TONES: readonly { tone: Tone; title: string; figure: string }[] = [
  { tone: "status-idle", title: "Headroom", figure: "≥16×" },
  { tone: "warning", title: "p99", figure: "2.8s" },
  { tone: "status-shedding", title: "Offered", figure: "3.0k rps" },
  { tone: "status-saturated", title: "Errors", figure: "28%" },
  { tone: "status-down", title: "Errors", figure: "100%" },
];

export const Cards: Story = {
  render: () => (
    <Section title="Card" hint="A title bar, rows or text, sections, and a foot that says why">
      {TONES.map(({ tone, title, figure }) => (
        <PanelCard key={tone} tone={tone} width="narrow">
          <PanelCardHeader>
            <Gauge aria-hidden />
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
    </Section>
  ),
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
