import { expect } from "storybook/test";

import { buildStatusBadgeGroups, toBadgeGroupCounts } from "@/board/node-badges";
import { buildBodyRows } from "@/board/node-figures";
import {
  getFooterDrop,
  getStatusBadgeCentre,
  STATUS_BADGE_GLYPH_RATIO,
  STATUS_BADGE_RADIUS,
} from "@/board/node-frame";
import { getCardBounds } from "@/board/node-geometry";
import { StatusIcon } from "@/components/canvas/status-icon";
import { BADGE_LEVEL_COLOUR, STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";

import { Section } from "../design-system/scaffold";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Finding, NodeState } from "kzkt/simulation/output";

/**
 * The footer under a node's card, which holds its badge row, drawn from the geometry the
 * board uses, and the body row that writes the status.
 *
 * The board draws it in Pixi, which no story mounts. This draws the same footer, discs and
 * glyphs in SVG, at the places `node-frame.ts` gives. The footer is open only while the card
 * carries a badge, and the discs are at one pitch inside it and do not touch.
 * The status word is in the body (`buildBodyRows`), not in the badge row: in the usage row
 * with its figure, or alone as the replicas row's label. In both cases the crest gets a
 * ring in the status colour.
 */
const meta = {
  title: "Canvas/StatusBadgeRow",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const AT = { x: 0, y: 0 };
const CARD = getCardBounds(AT);
const FOOTER_HEIGHT = getFooterDrop(1);

const state = (over: Partial<NodeState>): NodeState => ({
  offeredRps: 2000,
  throughputRps: 2000,
  utilisation: 0.5,
  backlog: 0,
  latencyP99Ms: 80,
  latencyP50Ms: 20,
  errorRate: 0,
  replicas: 2,
  costUnits: 0,
  loadStatus: "healthy",
  status: "healthy",
  latencyP99BreakdownMs: { serviceMs: 50, queueingMs: 0, callWaitMs: 30 },
  ...over,
});

const errorFinding: Finding = {
  ruleId: "sync.without-timeout-into-saturated",
  severity: "error",
  subjects: [{ kind: "node", id: "api" }],
  title: "Waiting with no timeout on a saturated node",
  message: "A call with no timeout waits on a node past its capacity.",
  meaning: "Every thread that waits is a thread that cannot serve.",
  howToFix: "Give the target more capacity.",
};

interface Row {
  name: string;
  state: NodeState;
  finding?: Finding;
  /** The body row that writes the status, as label and value, which the play function checks. */
  statusRow: string;
}

const ROWS: readonly Row[] = [
  {
    name: "Healthy. No badge, so the footer stays shut and the card ends at its meter.",
    state: state({}),
    statusRow: "",
  },
  {
    name: "Failing, with its errors. Overlapped, these two read as one wide mark.",
    state: state({ errorRate: 0.5, throughputRps: 1000 }),
    statusRow: "failing",
  },
  {
    name: "A full pool, behind a finding and its errors: the widest row.",
    state: state({ status: "queueing", utilisation: 1, errorRate: 0.4, throughputRps: 1200 }),
    finding: errorFinding,
    statusRow: "thread pool full",
  },
  {
    name: "Saturated. The status takes the usage row.",
    state: state({ status: "saturated", utilisation: 1.4, errorRate: 0.3, throughputRps: 1400 }),
    finding: errorFinding,
    statusRow: "saturated ≥100% 140%",
  },
  {
    name: "Shedding, alone.",
    state: state({ status: "shedding", throughputRps: 1800 }),
    statusRow: "shedding 50%",
  },
  {
    name: "Down.",
    state: state({ status: "down", replicas: 0, errorRate: 1 }),
    statusRow: "down",
  },
];

/** World to SVG: x from the card's left edge, y down from the card's lower edge. */
const toSvg = (point: { x: number; y: number }) => ({
  x: point.x - CARD.minX,
  y: CARD.minY - point.y,
});

function BadgeRow({ row }: { row: Row }) {
  const groups = buildStatusBadgeGroups(row.state, row.finding);
  const badgeGroupCounts = toBadgeGroupCounts(groups);
  // No component: the card then reads as a service, which has a usage row.
  const bodyRows = buildBodyRows(row.state, undefined);
  const statusRow = bodyRows.find((bodyRow) => bodyRow.status !== undefined);
  const ringStatus = statusRow?.isFailing ? "saturated" : statusRow?.status;
  const ringTone = ringStatus && TEXT_TONE[STATUS_COLOUR[ringStatus]];
  const statusRowText = statusRow
    ? [statusRow.label, statusRow.limit, statusRow.value].filter(Boolean).join(" ")
    : "";
  const glyphSize = STATUS_BADGE_RADIUS * 2 * STATUS_BADGE_GLYPH_RATIO;
  const width = CARD.maxX - CARD.minX;
  const footerHeight = groups.length > 0 ? FOOTER_HEIGHT : 0;

  return (
    <>
      <svg
        width={width}
        height={footerHeight}
        viewBox={`0 0 ${width.toString()} ${footerHeight.toString()}`}
        className="overflow-visible border-t border-border"
        data-testid="badge-row"
      >
        {footerHeight > 0 && (
          <path
            d={`M0 0 V${footerHeight.toString()} H${width.toString()} V0`}
            fill="none"
            stroke="currentColor"
            className="text-border"
            data-testid="footer-outline"
          />
        )}
        {groups.flatMap((group, groupIndex) =>
          group.badges.map((badge, indexInGroup) => {
            const centre = toSvg(
              getStatusBadgeCentre(AT, badgeGroupCounts, groupIndex, indexInGroup),
            );
            return (
              <g
                key={`${groupIndex.toString()}.${indexInGroup.toString()}`}
                className={TEXT_TONE[BADGE_LEVEL_COLOUR[group.level]]}
              >
                <circle
                  cx={centre.x}
                  cy={centre.y}
                  r={STATUS_BADGE_RADIUS}
                  fill="currentColor"
                  data-testid="badge-disc"
                />
                <StatusIcon
                  label={badge.label}
                  status={badge.status}
                  isFailing={badge.isFailing}
                  severity={badge.severity}
                  x={centre.x - glyphSize / 2}
                  y={centre.y - glyphSize / 2}
                  width={glyphSize}
                  height={glyphSize}
                  className="text-background"
                />
              </g>
            );
          }),
        )}
      </svg>
      <span className="flex items-center gap-2 font-mono text-xs">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="7" className="fill-muted" />
          {ringTone && (
            <circle
              cx="8"
              cy="8"
              r="5.5"
              fill="none"
              strokeWidth="2"
              className={ringTone}
              stroke="currentColor"
              data-testid="crest-ring"
            />
          )}
        </svg>
        <span data-testid="status-row">{statusRowText}</span>
      </span>
    </>
  );
}

export const Rows: Story = {
  render: () => (
    <Section
      stacked
      title="The footer and its badge row"
      hint="Worst group first, discs only, in a footer that opens only for a badge. Under each: the crest, ringed in the status colour, and the body row that writes the status."
    >
      {ROWS.map((row) => (
        <div key={row.name} className="flex flex-col gap-1 pb-3">
          <span className="text-xs text-muted-foreground">{row.name}</span>
          <BadgeRow row={row} />
        </div>
      ))}
    </Section>
  ),
  play: async ({ canvasElement }) => {
    await document.fonts.ready;
    const rows = [...canvasElement.querySelectorAll<SVGSVGElement>('[data-testid="badge-row"]')];
    await expect(rows).toHaveLength(ROWS.length);

    const statusRows = [
      ...canvasElement.querySelectorAll<HTMLElement>('[data-testid="status-row"]'),
    ].map((element) => element.textContent);
    await expect(statusRows).toEqual(ROWS.map((row) => row.statusRow));

    const ringed = [
      ...canvasElement.querySelectorAll<HTMLElement>('[data-testid="status-row"]'),
    ].map((element) => element.parentElement?.querySelector('[data-testid="crest-ring"]') !== null);
    await expect(ringed).toEqual(ROWS.map((row) => row.statusRow !== ""));

    // A footer opens only on a card with a badge.
    const opened = rows.map((row) => row.querySelector('[data-testid="footer-outline"]') !== null);
    await expect(opened).toEqual(
      ROWS.map((row) => buildStatusBadgeGroups(row.state, row.finding).length > 0),
    );

    rows.forEach((row) => {
      // Every disc sits inside its footer.
      row.querySelectorAll<SVGCircleElement>('[data-testid="badge-disc"]').forEach((disc) => {
        expect(disc.cy.baseVal.value - disc.r.baseVal.value).toBeGreaterThanOrEqual(0);
        expect(disc.cy.baseVal.value + disc.r.baseVal.value).toBeLessThanOrEqual(FOOTER_HEIGHT);
      });

      // The discs in a row do not touch.
      const discs = [...row.querySelectorAll<SVGCircleElement>('[data-testid="badge-disc"]')]
        .map((disc) => ({
          left: disc.cx.baseVal.value - disc.r.baseVal.value,
          right: disc.cx.baseVal.value + disc.r.baseVal.value,
        }))
        .sort((a, b) => a.left - b.left);
      discs.slice(1).forEach((disc, index) => {
        expect(disc.left).toBeGreaterThan(discs[index]?.right ?? -Infinity);
      });
    });
  },
};
