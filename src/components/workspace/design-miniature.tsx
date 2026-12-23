import { useMemo } from "react";

import { buildMiniature, MINIATURE_BOX } from "@/board/miniature";
import { components } from "@/components/canvas/registry";
import { TYPE_ICON } from "@/components/ui/icons";
import { CATEGORY_TEXT } from "@/shared/lib/colours";
import { typeIconName } from "@/shared/lib/component-icons";
import { cn } from "@/shared/utils/cn";

import type { MiniatureCrest, MiniatureName } from "@/board/miniature";
import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

interface DesignMiniatureProps {
  design: Design;
  /** Only the large size has room to read a name. */
  hasNames?: boolean;
  className?: string;
}

interface MiniatureCrestMarkProps {
  crest: MiniatureCrest;
  radius: number;
}

interface MiniatureNameTextProps {
  name: MiniatureName;
  fontSizeUnits: number;
}

const VIEW_BOX = `0 0 ${String(MINIATURE_BOX.width)} ${String(MINIATURE_BOX.height)}`;
const GLYPH_SHARE_OF_DIAMETER = 0.56;

const buildPathData = (points: readonly Point[]): string =>
  points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join("");

/**
 * A design as one small drawing, for a list of designs. The drawing is the same at every size,
 * because the caller sizes the box and the view box keeps it five to three.
 */
export function DesignMiniature({ design, hasNames = false, className }: DesignMiniatureProps) {
  const miniature = useMemo(() => buildMiniature(design, components), [design]);
  const shownNames = hasNames ? miniature.names : [];
  const edgePaths = miniature.edges.map((edge) => ({
    edgeId: edge.edgeId,
    pathData: buildPathData(edge.points),
  }));

  return (
    <svg
      aria-hidden
      data-slot="design-miniature"
      viewBox={VIEW_BOX}
      preserveAspectRatio="xMidYMid meet"
      className={cn("block size-full", className)}
    >
      {edgePaths.map((edge) => (
        <path
          key={edge.edgeId}
          d={edge.pathData}
          fill="none"
          strokeWidth={miniature.edgeWidth}
          strokeLinejoin="round"
          className="stroke-canvas-edge"
        />
      ))}
      {miniature.crests.map((crest) => (
        <MiniatureCrestMark key={crest.nodeId} crest={crest} radius={miniature.crestRadius} />
      ))}
      {shownNames.map((name) => (
        <MiniatureNameText
          key={name.nodeId}
          name={name}
          fontSizeUnits={miniature.nameFontSizeUnits}
        />
      ))}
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

function MiniatureNameText({ name, fontSizeUnits }: MiniatureNameTextProps) {
  const [firstLine, secondLine] = name.lines;

  return (
    <text
      x={name.anchor.x}
      y={name.anchor.y}
      textAnchor="middle"
      fontSize={fontSizeUnits}
      fontWeight={500}
      strokeWidth={4}
      paintOrder="stroke"
      className="fill-muted-foreground stroke-background font-sans"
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
