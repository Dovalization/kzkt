import { useId } from "react";

import { File, ShipWheel, Telescope } from "lucide-react";

import { components } from "@/components/canvas/registry";
import { TYPE_ICON } from "@/components/ui/icons";
import { CATEGORY_TEXT } from "@/shared/lib/colours";
import { typeIconName } from "@/shared/lib/component-icons";
import { cn } from "@/shared/utils/cn";

import type { ImportSource } from "@/components/designs/detect-import-source";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export const IMPORT_KINDS: Record<
  ImportSource,
  { name: string; icon: LucideIcon; endings: readonly string[]; says: string; reading: string }
> = {
  kubernetes: {
    name: "Kubernetes",
    icon: ShipWheel,
    endings: [".yaml"],
    says: "Your workloads and services become nodes, with their replicas and the calls between them.",
    reading: "These are Kubernetes manifests.",
  },
  otel: {
    name: "OpenTelemetry",
    icon: Telescope,
    endings: [".json", ".jsonl", ".gz"],
    says: "The services in your traces and who calls whom, with the rates and times that were measured.",
    reading: "This is an OpenTelemetry trace export.",
  },
  design: {
    name: "Design file",
    icon: File,
    endings: [".design.yaml"],
    says: "A design from KZKT, exactly as somebody saved it, with its traffic.",
    reading: "This is a design file.",
  },
};

const KIND_ORDER: readonly ImportSource[] = ["kubernetes", "otel", "design"];

interface ImportKindCardsProps {
  /** Every card steps back, while a file is over the page. */
  isFaded: boolean;
  /** The kind of the file that is being read, whose card stands out. */
  readingKind: ImportSource | undefined;
}

interface MarkProps {
  componentId: string;
  x: number;
  y: number;
  radius?: number;
}

interface DesignGroundProps {
  /** Where the grid starts to show: the right end of the arrow. */
  from: number;
}

interface PictureProps {
  fileEdge: number;
  children: ReactNode;
}

/** What each kind of file gives, with a small picture of it: not a choice, the file says its kind. */
export function ImportKindCards({ isFaded, readingKind }: ImportKindCardsProps) {
  return (
    <ul className="grid gap-3.5 sm:grid-cols-3">
      {KIND_ORDER.map((kind) => {
        const { name, icon: Icon, endings, says } = IMPORT_KINDS[kind];
        const isRead = readingKind === kind;
        const isPassedOver = isFaded || (readingKind !== undefined && !isRead);

        return (
          <li
            key={kind}
            className={cn(
              "flex flex-col overflow-hidden rounded-[10px] border border-border transition-opacity motion-reduce:transition-none",
              isRead && "border-primary ring-3 ring-ring",
              isPassedOver && "opacity-45",
            )}
          >
            <span className="flex h-27.5 justify-center overflow-hidden border-b border-border bg-(--canvas-field)">
              <KindPicture kind={kind} />
            </span>
            <span className="flex flex-col gap-1 px-2.5 py-2.5">
              <span className="flex items-center gap-1.5">
                <Icon aria-hidden className="size-3.5 shrink-0" />
                <span className="text-base font-semibold">{name}</span>
                <span className="ml-auto flex gap-0.5">
                  {endings.map((ending) => (
                    <code
                      key={ending}
                      className="rounded-sm border border-border px-1 font-mono text-xs text-muted-foreground"
                    >
                      {ending}
                    </code>
                  ))}
                </span>
              </span>
              <span className="text-xs leading-4.5 text-muted-foreground">{says}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The picture is drawn in the pixels of a card at its usual width: the file in the left half, from
 * the edge of the text below it, the arrow in the middle, and the design in the right half.
 */
const PICTURE = { width: 314, height: 110, middle: 55, left: 10 } as const;

/**
 * The page of a design file: upright, 3 to 4, a little taller than the bars of a trace, and in the
 * middle of the room between the edge of the text and the arrow.
 */
const PAGE = { width: 48, height: 64, cut: 12, middle: 72, left: 48 } as const;

/** The longest line of a manifest, whose end is the right edge of its drawing. */
const LONGEST_LINE = "kind: StatefulSet";
const MANIFEST_SIZE = 10.5;
/** How wide that line is drawn in the mono face of the app, as measured. */
const LONGEST_LINE_WIDTH = 120.2;

/** The longest bar of a trace. */
const BAR_WIDTH = 122;

/** The side of one cell of the grid. The marks of a design stand on its crossings. */
const CELL = 22;
const MARK_RADIUS = 14;
/** The columns of a design: the last one leaves the same room at the right as the file at the left. */
const COLUMN = { first: 202, middle: 246, last: PICTURE.width - PICTURE.left - MARK_RADIUS };
const ROW = { top: PICTURE.middle - CELL, bottom: PICTURE.middle + CELL };
/** Where the first mark of a design starts to the right. */
const DESIGN_EDGE = COLUMN.first - MARK_RADIUS;
const ARROW_HALF = 8;

/** The upright lines that the grid has at a usual width, and past them for a wider card. */
const UPRIGHTS = [-5, -4, -3, -2, -1, 0, 2, 3, 4, 5, 6, 7, 8].map(
  (cell) => COLUMN.last + cell * CELL,
);
const LEVELS = [-2, -1, 0, 1, 2].map((cell) => PICTURE.middle + cell * CELL);

/** A mark of the board, as a card of a node wears it. */
function Mark({ componentId, x, y, radius = MARK_RADIUS }: MarkProps) {
  const component = components.get(componentId);
  if (!component) return null;
  const Icon = TYPE_ICON[typeIconName(component)];
  const side = radius * 1.2;

  return (
    <g
      transform={`translate(${String(x)} ${String(y)})`}
      className={CATEGORY_TEXT[component.category]}
    >
      <circle r={radius} fill="currentColor" />
      <Icon x={-side / 2} y={-side / 2} size={side} strokeWidth={2.2} className="text-background" />
    </g>
  );
}

function Call({ d }: { d: string }) {
  return (
    <path
      d={d}
      fill="none"
      strokeWidth={1.5}
      strokeDasharray="4 3"
      className="stroke-canvas-edge"
    />
  );
}

/**
 * The board's grid behind the design. It fades out to the left, so it is gone at the arrow and never
 * under the file.
 */
function DesignGround({ from }: DesignGroundProps) {
  const fadeId = useId();
  const maskId = useId();
  const reach = PICTURE.width * 2;

  return (
    <g data-slot="design-ground">
      <linearGradient id={fadeId} gradientUnits="userSpaceOnUse" x1={from} x2={from + 3 * CELL}>
        <stop offset="0" stopColor="black" />
        <stop offset="1" stopColor="white" />
      </linearGradient>
      <mask
        id={maskId}
        maskUnits="userSpaceOnUse"
        x={from}
        y={0}
        width={reach}
        height={PICTURE.height}
      >
        <rect x={from} y={0} width={reach} height={PICTURE.height} fill={`url(#${fadeId})`} />
      </mask>
      <g mask={`url(#${maskId})`} className="stroke-(--canvas-grid-minor) opacity-60">
        {UPRIGHTS.map((x) => (
          <path key={x} d={`M${String(x)} 0V${String(PICTURE.height)}`} />
        ))}
        {LEVELS.map((y) => (
          <path key={y} d={`M${String(from)} ${String(y)}H${String(reach)}`} />
        ))}
      </g>
    </g>
  );
}

/**
 * The file at the left, the arrow, and the system it gives at the right. The arrow stands halfway
 * between what is drawn on its two sides, `fileEdge` at the left.
 */
function Picture({ fileEdge, children }: PictureProps) {
  const arrow = (fileEdge + DESIGN_EDGE) / 2;

  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${String(PICTURE.width)} ${String(PICTURE.height)}`}
      className="h-full w-full overflow-visible"
    >
      <DesignGround from={arrow + ARROW_HALF} />
      {children}
      <path
        d={`M${String(arrow - ARROW_HALF)} ${String(PICTURE.middle)}h16m-6-6 6 6-6 6`}
        fill="none"
        strokeWidth={1.5}
        className="stroke-muted-foreground"
      />
    </svg>
  );
}

function KindPicture({ kind }: { kind: ImportSource }) {
  const { left, middle } = PICTURE;

  if (kind === "kubernetes") {
    return (
      <Picture fileEdge={left + LONGEST_LINE_WIDTH}>
        <g fontSize={MANIFEST_SIZE} className="fill-muted-foreground font-mono">
          <text x={left} y={middle - 20}>
            kind: Ingress
          </text>
          <text x={left} y={middle - 4}>
            kind: Deployment
          </text>
          <text x={left} y={middle + 12} className="fill-muted-foreground-subtle">
            replicas: 3
          </text>
          <text x={left} y={middle + 28}>
            {LONGEST_LINE}
          </text>
        </g>
        <Call d={`M${String(COLUMN.first)} ${String(middle)}H${String(COLUMN.last)}`} />
        <Mark componentId="load-balancer" x={COLUMN.first} y={middle} />
        <Mark componentId="app-server" x={COLUMN.middle} y={middle} />
        <Mark componentId="sql-store" x={COLUMN.last} y={middle} />
      </Picture>
    );
  }
  if (kind === "otel") {
    return (
      <Picture fileEdge={left + BAR_WIDTH}>
        <g className="fill-canvas-category-compute">
          <rect x={left} y={middle - 30} width={BAR_WIDTH} height={9} rx={1.5} />
          <rect x={left + 12} y={middle - 13} width={90} height={9} rx={1.5} />
        </g>
        <rect
          x={left + 24}
          y={middle + 4}
          width={40}
          height={9}
          rx={1.5}
          className="fill-canvas-category-storage"
        />
        <rect
          x={left + 68}
          y={middle + 21}
          width={50}
          height={9}
          rx={1.5}
          className="fill-canvas-category-messaging"
        />
        <Call
          d={`M${String(COLUMN.first)} ${String(middle)}H${String(COLUMN.middle)}V${String(ROW.top)}H${String(COLUMN.last)}`}
        />
        <Call
          d={`M${String(COLUMN.middle)} ${String(middle)}V${String(ROW.bottom)}H${String(COLUMN.last)}`}
        />
        <Mark componentId="app-server" x={COLUMN.first} y={middle} />
        <Mark componentId="nosql-store" x={COLUMN.last} y={ROW.top} />
        <Mark componentId="queue" x={COLUMN.last} y={ROW.bottom} />
      </Picture>
    );
  }
  return (
    <Picture fileEdge={PAGE.left + PAGE.width}>
      <path
        d={`M${String(PAGE.left)} ${String(middle - PAGE.height / 2)}h${String(PAGE.width - PAGE.cut)}l${String(PAGE.cut)} ${String(PAGE.cut)}v${String(PAGE.height - PAGE.cut)}h-${String(PAGE.width)}z`}
        fill="none"
        strokeWidth={1.5}
        strokeLinejoin="round"
        className="stroke-muted-foreground"
      />
      <Call d={`M${String(PAGE.middle - 11)} ${String(middle + 8)}h22`} />
      <Mark componentId="app-server" x={PAGE.middle - 11} y={middle + 8} radius={8} />
      <Mark componentId="sql-store" x={PAGE.middle + 11} y={middle + 8} radius={8} />
      <Call d={`M${String(COLUMN.first)} ${String(ROW.top)}H${String(COLUMN.last)}`} />
      <Call
        d={`M${String(COLUMN.middle)} ${String(ROW.top)}V${String(ROW.bottom)}H${String(COLUMN.last)}`}
      />
      <Mark componentId="load-balancer" x={COLUMN.first} y={ROW.top} />
      <Mark componentId="app-server" x={COLUMN.middle} y={ROW.top} />
      <Mark componentId="nosql-store" x={COLUMN.last} y={ROW.top} />
      <Mark componentId="sql-store" x={COLUMN.last} y={ROW.bottom} />
    </Picture>
  );
}
