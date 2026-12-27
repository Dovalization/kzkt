import { useId, useMemo } from "react";

import { buildMiniature, MINIATURE_BOX, MINIATURE_CREST_RADIUS } from "@/board/miniature";
import { components } from "@/components/canvas/registry";
import { TYPE_ICON } from "@/components/ui/icons";
import { CATEGORY_TEXT } from "@/shared/lib/colours";
import { typeIconName } from "@/shared/lib/component-icons";
import { cn } from "@/shared/utils/cn";

import type { Miniature, MiniatureCrest, MiniatureName, MiniatureVariant } from "@/board/miniature";
import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

interface DesignMiniatureProps {
  design: Design;
  /**
   * `thumbnail` for a row, `preview` for the large drawing that names the nodes, `card` for a
   * box of any shape, which the ground fills and the drawing stands in the middle of.
   */
  variant: MiniatureVariant;
  className?: string;
  /** The ground fills a box of any shape, and the drawing stands in the middle of it. */
  isFramed?: boolean;
}

interface MiniatureCrestMarkProps {
  crest: MiniatureCrest;
  radius: number;
}

interface MiniatureNameTextProps {
  name: MiniatureName;
  fontSizeUnits: number;
}

/**
 * The line and the grid for each class. A small drawing has solid lines, because a dash blurs at
 * that size, and a coarser grid, so a cell is about ten pixels at the row's 66 × 40.
 */
const VARIANT_MARKS = {
  thumbnail: { edgeWidth: 4, edgeDash: undefined, gridStep: 57 },
  preview: { edgeWidth: 1.7, edgeDash: "4 3.5", gridStep: 19 },
  card: { edgeWidth: 2.3, edgeDash: "6 4.5", gridStep: 27 },
} as const satisfies Record<
  MiniatureVariant,
  { edgeWidth: number; edgeDash: string | undefined; gridStep: number }
>;

const VIEW_BOX = `0 0 ${String(MINIATURE_BOX.width)} ${String(MINIATURE_BOX.height)}`;
const GLYPH_SHARE_OF_DIAMETER = 0.56;

/** The top and the foot of a name, so that a name of two lines stays inside the box. */
const listNameEnds = (name: MiniatureName, fontSizeUnits: number): Point[] => {
  const { x, y } = name.anchor;
  return [
    { x, y: y - fontSizeUnits },
    { x, y: y + (name.lines.length - 1) * name.lineHeightUnits },
  ];
};

/** The move that puts the middle of what is drawn at the middle of the box. */
const getCentringOffset = (miniature: Miniature, shownNames: readonly MiniatureName[]): Point => {
  const points = [
    ...miniature.crests.map((crest) => crest.centre),
    ...miniature.edges.flatMap((edge) => edge.points),
    ...shownNames.flatMap((name) => listNameEnds(name, miniature.nameFontSizeUnits)),
  ];
  if (points.length === 0) return { x: 0, y: 0 };
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    x: (MINIATURE_BOX.width - Math.min(...xs) - Math.max(...xs)) / 2,
    y: (MINIATURE_BOX.height - Math.min(...ys) - Math.max(...ys)) / 2,
  };
};

const buildPathData = (points: readonly Point[]): string =>
  points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join("");

/**
 * A design as one small drawing on the board's ground and grid, for a list of designs. The
 * positions are the same at every size, because the caller sizes the box and the view box keeps
 * it five to three. The crest and the line have a size for each `variant`.
 */
export function DesignMiniature({
  design,
  variant,
  className,
  isFramed = false,
}: DesignMiniatureProps) {
  const gridId = useId();
  const miniature = useMemo(() => buildMiniature(design, components), [design]);
  const marks = VARIANT_MARKS[variant];
  const crestRadius = MINIATURE_CREST_RADIUS[variant] * miniature.markShare;
  const edgeWidth = marks.edgeWidth * miniature.markShare;
  const shownNames = variant === "preview" ? miniature.names : [];
  const gridFill = `url(#${gridId})`;
  const gridPath = `M${String(marks.gridStep)} 0H0V${String(marks.gridStep)}`;
  const isCard = variant === "card" || isFramed;
  // A box of another shape than the drawing shows past the view box, so the ground goes there.
  const ground = isCard
    ? {
        x: -MINIATURE_BOX.width,
        y: -MINIATURE_BOX.height,
        width: MINIATURE_BOX.width * 3,
        height: MINIATURE_BOX.height * 3,
      }
    : { x: 0, y: 0, width: MINIATURE_BOX.width, height: MINIATURE_BOX.height };
  const offset = isCard ? getCentringOffset(miniature, shownNames) : { x: 0, y: 0 };
  const drawingTransform = `translate(${offset.x.toFixed(2)} ${offset.y.toFixed(2)})`;
  const edgePaths = miniature.edges.map((edge) => ({
    edgeId: edge.edgeId,
    pathData: buildPathData(edge.points),
  }));

  return (
    <svg
      aria-hidden
      data-slot="design-miniature"
      data-variant={variant}
      viewBox={VIEW_BOX}
      preserveAspectRatio="xMidYMid meet"
      className={cn("block size-full", isCard && "overflow-visible", className)}
    >
      <defs>
        <pattern
          id={gridId}
          width={marks.gridStep}
          height={marks.gridStep}
          patternUnits="userSpaceOnUse"
        >
          <path
            d={gridPath}
            fill="none"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            className="stroke-(--canvas-grid-minor) opacity-60"
          />
        </pattern>
      </defs>
      <rect {...ground} className="fill-(--canvas-field)" />
      <rect {...ground} fill={gridFill} />
      <g transform={drawingTransform}>
        {edgePaths.map((edge) => (
          <path
            key={edge.edgeId}
            d={edge.pathData}
            fill="none"
            strokeWidth={edgeWidth}
            strokeDasharray={marks.edgeDash}
            strokeLinejoin="round"
            className="stroke-canvas-edge"
          />
        ))}
        {miniature.crests.map((crest) => (
          <MiniatureCrestMark key={crest.nodeId} crest={crest} radius={crestRadius} />
        ))}
        {shownNames.map((name) => (
          <MiniatureNameText
            key={name.nodeId}
            name={name}
            fontSizeUnits={miniature.nameFontSizeUnits}
          />
        ))}
      </g>
    </svg>
  );
}

function MiniatureCrestMark({ crest, radius }: MiniatureCrestMarkProps) {
  const component = components.get(crest.componentId);
  const Icon = component ? TYPE_ICON[typeIconName(component)] : undefined;
  const tone = component ? CATEGORY_TEXT[component.category] : "text-muted-foreground-subtle";
  const glyphSize = radius * 2 * GLYPH_SHARE_OF_DIAMETER;
  const glyphOffset = -glyphSize / 2;
  const transform = `translate(${crest.centre.x.toFixed(2)} ${crest.centre.y.toFixed(2)})`;

  return (
    <g transform={transform} className={tone}>
      <circle r={radius} fill="currentColor" />
      {Icon && (
        <Icon
          x={glyphOffset}
          y={glyphOffset}
          size={glyphSize}
          strokeWidth={2.2}
          className="text-background"
        />
      )}
    </g>
  );
}

/** The board's ground as an outline, so a name stays legible where it lies on an edge. */
function MiniatureNameText({ name, fontSizeUnits }: MiniatureNameTextProps) {
  const [firstLine, secondLine] = name.lines;

  return (
    <text
      x={name.anchor.x}
      y={name.anchor.y}
      textAnchor={name.textAnchor}
      fontSize={fontSizeUnits}
      fontWeight={500}
      strokeWidth={4}
      strokeLinejoin="round"
      paintOrder="stroke"
      className="fill-muted-foreground stroke-(--canvas-field) font-sans"
    >
      <tspan x={name.anchor.x}>{firstLine}</tspan>
      {secondLine && (
        <tspan x={name.anchor.x} dy={name.lineHeightUnits}>
          {secondLine}
        </tspan>
      )}
    </text>
  );
}
