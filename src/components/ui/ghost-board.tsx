/** Each card: its left and top edge in the drawing. A crest sits on the middle of its top edge. */
const CARDS: readonly (readonly [number, number])[] = [
  [96, 268],
  [336, 268],
  [576, 128],
  [816, 128],
  [576, 268],
  [816, 268],
  [576, 408],
  [816, 408],
  [1056, 408],
];

/** Each line: from the right edge of one card to the left edge of the next, at mid-height. */
const LINES: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [1, 4],
  [1, 6],
  [2, 3],
  [4, 5],
  [6, 7],
  [7, 8],
];

const CARD_WIDTH = 168;
const CARD_HEIGHT = 104;

/**
 * An empty board under a window: the grid and a few cards with nothing in them, always the same
 * drawing. It says what the address would open, and nothing about what the design holds.
 */
export function GhostBoard() {
  return (
    <div
      aria-hidden
      data-slot="ghost-board"
      className="pointer-events-none fixed inset-x-0 top-12 bottom-0 bg-[linear-gradient(var(--border)_1px,transparent_1px),linear-gradient(90deg,var(--border)_1px,transparent_1px)] bg-size-[24px_24px] bg-center opacity-60 [mask-image:radial-gradient(closest-side,black,transparent)]"
    >
      <svg
        viewBox="0 0 1320 620"
        preserveAspectRatio="xMidYMid meet"
        className="size-full fill-none stroke-muted-foreground"
        strokeDasharray="6 5"
        strokeWidth={1.5}
      >
        {LINES.map(([from, to]) => {
          const [fromLeft = 0, fromTop = 0] = CARDS[from] ?? [];
          const [toLeft = 0, toTop = 0] = CARDS[to] ?? [];
          const fromX = fromLeft + CARD_WIDTH;
          const fromY = fromTop + CARD_HEIGHT / 2;
          const toY = toTop + CARD_HEIGHT / 2;
          const middleX = (fromX + toLeft) / 2;
          return (
            <path
              key={`${from.toString()}-${to.toString()}`}
              d={`M${fromX.toString()} ${fromY.toString()}H${middleX.toString()}V${toY.toString()}H${toLeft.toString()}`}
            />
          );
        })}
        {CARDS.map(([left, top]) => (
          <g key={`${left.toString()}-${top.toString()}`}>
            <rect x={left} y={top} width={CARD_WIDTH} height={CARD_HEIGHT} rx={6} />
            <circle cx={left + CARD_WIDTH / 2} cy={top} r={18} className="fill-background" />
          </g>
        ))}
      </svg>
    </div>
  );
}
