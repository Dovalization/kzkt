import { expect } from "storybook/test";

import { buildStatusBadgeGroups, toBadgeRowShape } from "@/board/node-badges";
import { buildBodyRows } from "@/board/node-figures";
import {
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
 * The row of marks under a node's card, drawn from the geometry the board uses, and the
 * body row that writes the status.
 *
 * The board draws it in Pixi, which no story mounts. This draws the same discs and glyphs
 * in SVG, at the places `node-frame.ts` gives. The discs are at one pitch and do not touch.
 * The status word is in the body (`buildBodyRows`), not in the badge row: in the usage row
 * with its figure, or alone as the replicas row's label. In the second case the crest gets
 * a ring in the status colour.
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
const ROW_HEIGHT = STATUS_BADGE_RADIUS * 2 + 8;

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
  status: "healthy",
  latencyP99BreakdownMs: { serviceMs: 50, queueingMs: 0, callWaitMs: 30 },
  ...over,
});

const errorFinding: Finding = {
  ruleId: "sync.without-timeout-into-saturated",
  severity: "error",
  subjects: [{ kind: "node", id: "api" }],
  title: "Waiting forever on a saturated node",
  message: "A call with no timeout waits on a node past its capacity.",
  explain: "Every thread that waits is a thread that cannot serve.",
};

interface Row {
  name: string;
  state: NodeState;
  finding?: Finding;
  /** The body row that writes the status, as label and value, which the play function checks. */
  statusRow: string;
  /** Whether the replicas row carries the status, which rings the crest. */
  hasRing: boolean;
}

const ROWS: readonly Row[] = [
  {
    name: "Failing, with its errors. Overlapped, these two read as one wide mark.",
    state: state({ errorRate: 0.5, throughputRps: 1000 }),
    statusRow: "failing",
    hasRing: true,
  },
  {
    name: "A full pool, behind a finding and its errors: the widest row.",
    state: state({ status: "queueing", utilisation: 1, errorRate: 0.4, throughputRps: 1200 }),
    finding: errorFinding,
    statusRow: "pool exhausted",
    hasRing: true,
  },
  {
    name: "Saturated. The status takes the usage row.",
    state: state({ status: "saturated", utilisation: 1.4, errorRate: 0.3, throughputRps: 1400 }),
    finding: errorFinding,
    statusRow: "saturated 140%",
    hasRing: false,
  },
  {
    name: "Shedding, alone.",
    state: state({ status: "shedding", throughputRps: 1800 }),
    statusRow: "shedding 50%",
    hasRing: false,
  },
  {
    name: "Down.",
    state: state({ status: "down", replicas: 0, errorRate: 1 }),
    statusRow: "down",
    hasRing: true,
  },
];

/** World to SVG: x from the card's left edge, y down from the card's lower edge. */
const toSvg = (point: { x: number; y: number }) => ({
  x: point.x - CARD.minX,
  y: CARD.minY - point.y,
});

function BadgeRow({ row }: { row: Row }) {
  const groups = buildStatusBadgeGroups(row.state, row.finding);
  const shape = toBadgeRowShape(groups);
  // No component: the card then reads as a service, which has a usage row.
  const bodyRows = buildBodyRows(row.state, undefined);
  const statusRow = bodyRows.find((bodyRow) => bodyRow.status !== undefined);
  const replicasRow = bodyRows[0];
  const ringStatus = replicasRow?.isFailing ? "saturated" : replicasRow?.status;
  const ringTone = ringStatus && TEXT_TONE[STATUS_COLOUR[ringStatus]];
  const statusRowText = statusRow
    ? [statusRow.label, statusRow.value].filter(Boolean).join(" ")
    : "";
  const glyphSize = STATUS_BADGE_RADIUS * 2 * STATUS_BADGE_GLYPH_RATIO;

  return (
    <>
      <svg
        width={CARD.maxX - CARD.minX}
        height={ROW_HEIGHT + 4}
        viewBox={`0 0 ${(CARD.maxX - CARD.minX).toString()} ${(ROW_HEIGHT + 4).toString()}`}
        className="overflow-visible border-t border-border"
        data-testid="badge-row"
      >
        {groups.flatMap((group, groupIndex) =>
          group.badges.map((badge, indexInGroup) => {
            const centre = toSvg(getStatusBadgeCentre(AT, shape, groupIndex, indexInGroup));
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
      title="The badge row"
      hint="Worst group first, discs only. Under each: the crest, ringed when the replicas row carries the status, and the body row that writes it."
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
    await expect(ringed).toEqual(ROWS.map((row) => row.hasRing));

    rows.forEach((row) => {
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
