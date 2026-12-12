import { expect } from "storybook/test";

import {
  buildStatusBadgeGroups,
  getBadgeLevel,
  isStatusBadge,
  toBadgeRowShape,
} from "@/board/node-badges";
import { buildBodyRows } from "@/board/node-figures";
import {
  getStatusBadgeCentre,
  getStatusWordPoint,
  STATUS_BADGE_GLYPH_RATIO,
  STATUS_BADGE_RADIUS,
  STATUS_WORD,
} from "@/board/node-frame";
import { getCardBounds } from "@/board/node-geometry";
import { StatusIcon } from "@/components/canvas/status-icon";
import { BADGE_LEVEL_COLOUR, TEXT_TONE } from "@/shared/lib/colours";

import { Section } from "../design-system/scaffold";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Finding, NodeState } from "kzkt/simulation/output";

/**
 * The row of marks under a node's card, drawn from the geometry the board uses.
 *
 * The board draws it in Pixi, which no story mounts. This draws the same discs, glyphs and
 * status word in SVG, at the places `node-frame.ts` gives, so the row can be read and
 * checked in the real typeface. The discs are at one pitch and do not touch, and the
 * status word sits beside its own disc.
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
  /** Whether the row draws a status word, which the play function checks. */
  hasWord: boolean;
}

const ROWS: readonly Row[] = [
  {
    name: "Failing, with its errors. Overlapped, these two read as one wide mark.",
    state: state({ errorRate: 0.5, throughputRps: 1000 }),
    hasWord: true,
  },
  {
    name: "A full pool, behind a finding and its errors: the widest row.",
    state: state({ status: "queueing", utilisation: 1, errorRate: 0.4, throughputRps: 1200 }),
    finding: errorFinding,
    hasWord: true,
  },
  {
    name: "Saturated. The body writes the word in its usage row, so the badge row does not.",
    state: state({ status: "saturated", utilisation: 1.4, errorRate: 0.3, throughputRps: 1400 }),
    finding: errorFinding,
    hasWord: false,
  },
  {
    name: "Shedding, alone.",
    state: state({ status: "shedding", throughputRps: 1800 }),
    hasWord: true,
  },
  {
    name: "Down.",
    state: state({ status: "down", replicas: 0, errorRate: 1 }),
    hasWord: true,
  },
];

/** World to SVG: x from the card's left edge, y down from the card's lower edge. */
const toSvg = (point: { x: number; y: number }) => ({
  x: point.x - CARD.minX,
  y: CARD.minY - point.y,
});

function BadgeRow({ row }: { row: Row }) {
  const groups = buildStatusBadgeGroups(row.state, row.finding);
  // No component: the card then reads as a service, which has a usage row.
  const shape = toBadgeRowShape(groups, buildBodyRows(row.state, undefined));
  const statusBadge = groups.flatMap((group) => group.badges).find(isStatusBadge);
  const wordPoint = getStatusWordPoint(AT, shape);
  const glyphSize = STATUS_BADGE_RADIUS * 2 * STATUS_BADGE_GLYPH_RATIO;

  return (
    <svg
      width={CARD.maxX - CARD.minX}
      height={ROW_HEIGHT + 4}
      viewBox={`0 0 ${(CARD.maxX - CARD.minX).toString()} ${(ROW_HEIGHT + 4).toString()}`}
      className="overflow-visible border-t border-border"
      data-testid="badge-row"
      data-has-word={row.hasWord}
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
      {statusBadge && wordPoint && (
        <text
          x={toSvg(wordPoint).x}
          y={toSvg(wordPoint).y}
          dominantBaseline="central"
          fontSize={STATUS_WORD.fontSize}
          fill="currentColor"
          className={`font-mono ${TEXT_TONE[BADGE_LEVEL_COLOUR[getBadgeLevel(statusBadge)]]}`}
          data-testid="status-word"
        >
          {statusBadge.label}
        </text>
      )}
    </svg>
  );
}

export const Rows: Story = {
  render: () => (
    <Section
      stacked
      title="The badge row"
      hint="Worst group first. The status word follows its own disc, and the marks after it make room."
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

    rows.forEach((row) => {
      const word = row.querySelector<SVGTextElement>('[data-testid="status-word"]');
      expect(word !== null).toBe(row.dataset.hasWord === "true");
      if (!word) return;

      // In the face the board draws, the word ends before the next disc starts.
      const start = word.x.baseVal[0]?.value ?? 0;
      const end = start + word.getComputedTextLength();
      const discs = [...row.querySelectorAll<SVGCircleElement>('[data-testid="badge-disc"]')];
      const next = discs
        .map((disc) => disc.cx.baseVal.value - disc.r.baseVal.value)
        .filter((left) => left > start)
        .sort((a, b) => a - b)[0];

      if (next !== undefined) expect(end).toBeLessThanOrEqual(next);
      expect(end).toBeLessThanOrEqual(CARD.maxX - CARD.minX);
    });
  },
};
