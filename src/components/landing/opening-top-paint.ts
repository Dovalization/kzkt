/**
 * Paints the top of the block from its SVG into a canvas. The SVG is never shown: a phone rasters
 * an SVG layer in tiles and lets some of them arrive late while the board loads, so the top went
 * missing in straight-cut pieces. The film keeps setting the SVG's attributes and measuring its
 * paths, and this reads them once a frame.
 */

interface Inherited {
  fill: string;
  stroke: string;
  strokeWidthUnits: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  dashUnits: number[] | undefined;
  dashOffsetUnits: number;
}

const ROOT_STYLE: Inherited = {
  fill: "#000000",
  stroke: "none",
  strokeWidthUnits: 1,
  lineCap: "butt",
  lineJoin: "miter",
  dashUnits: undefined,
  dashOffsetUnits: 0,
};

const isLineCap = (value: string): value is CanvasLineCap =>
  value === "butt" || value === "round" || value === "square";
const isLineJoin = (value: string): value is CanvasLineJoin =>
  value === "miter" || value === "round" || value === "bevel";

const readOpacityShare = (element: SVGElement): number => {
  const attribute = element.getAttribute("opacity");
  const fromAttribute = attribute === null ? 1 : Number(attribute);
  const fromStyle = element.style.opacity === "" ? 1 : Number(element.style.opacity);
  return fromAttribute * fromStyle;
};

const readInherited = (element: SVGElement, parent: Inherited): Inherited => {
  const read = (name: string) => element.getAttribute(name);
  const dash = read("stroke-dasharray");
  const offset = read("stroke-dashoffset");
  const lineCap = read("stroke-linecap") ?? "";
  const lineJoin = read("stroke-linejoin") ?? "";
  return {
    fill: read("fill") ?? parent.fill,
    stroke: read("stroke") ?? parent.stroke,
    strokeWidthUnits: Number(read("stroke-width") ?? parent.strokeWidthUnits),
    lineCap: isLineCap(lineCap) ? lineCap : parent.lineCap,
    lineJoin: isLineJoin(lineJoin) ? lineJoin : parent.lineJoin,
    dashUnits:
      dash === null
        ? parent.dashUnits
        : dash
            .trim()
            .split(/[\s,]+/)
            .map(Number),
    dashOffsetUnits: offset === null ? parent.dashOffsetUnits : Number(offset),
  };
};

const findClipPath = (element: SVGElement): Path2D | undefined => {
  const reference = element.getAttribute("clip-path")?.match(/url\(#([^)]+)\)/)?.[1];
  if (!reference) return undefined;
  const shape = element.ownerSVGElement?.getElementById(reference)?.querySelector("path");
  const shapePath = shape?.getAttribute("d");
  return shapePath ? new Path2D(shapePath) : undefined;
};

/** Scratch canvases for groups with an opacity, which SVG composites as one picture. */
const createLayerPool = () => {
  const layers: HTMLCanvasElement[] = [];
  return (depth: number, like: HTMLCanvasElement) => {
    const layer = layers[depth] ?? document.createElement("canvas");
    layers[depth] = layer;
    if (layer.width !== like.width || layer.height !== like.height) {
      layer.width = like.width;
      layer.height = like.height;
    }
    return layer;
  };
};

const renderShape = (
  context: CanvasRenderingContext2D,
  shape: SVGPathElement,
  style: Inherited,
) => {
  const shapePath = shape.getAttribute("d");
  if (!shapePath) return;
  const path = new Path2D(shapePath);
  const declaredLength = shape.getAttribute("pathLength");
  const dashScale = declaredLength === null ? 1 : shape.getTotalLength() / Number(declaredLength);
  context.save();
  context.globalAlpha *= readOpacityShare(shape);
  if (style.fill !== "none") {
    context.fillStyle = style.fill;
    context.fill(path);
  }
  if (style.stroke !== "none" && style.strokeWidthUnits > 0) {
    context.strokeStyle = style.stroke;
    context.lineWidth = style.strokeWidthUnits;
    context.lineCap = style.lineCap;
    context.lineJoin = style.lineJoin;
    context.setLineDash((style.dashUnits ?? []).map((units) => units * dashScale));
    context.lineDashOffset = style.dashOffsetUnits * dashScale;
    context.stroke(path);
  }
  context.restore();
};

export const createTopPainter = () => {
  const findLayer = createLayerPool();

  const renderChildren = (
    context: CanvasRenderingContext2D,
    group: SVGElement,
    style: Inherited,
    depth: number,
  ) => {
    [...group.children].forEach((child) => {
      if (!(child instanceof SVGElement)) return;
      if (child.getAttribute("display") === "none" || child.style.display === "none") return;
      const childStyle = readInherited(child, style);
      if (child instanceof SVGPathElement) renderShape(context, child, childStyle);
      else if (child instanceof SVGGElement) renderGroup(context, child, childStyle, depth + 1);
    });
  };

  const renderGroup = (
    context: CanvasRenderingContext2D,
    group: SVGGElement,
    style: Inherited,
    depth: number,
  ) => {
    const opacityShare = readOpacityShare(group);
    if (opacityShare <= 0.002) return;
    const clip = findClipPath(group);
    const isLayered = opacityShare < 0.998;
    const target = isLayered ? findLayer(depth, context.canvas).getContext("2d") : context;
    if (!target) return;
    if (isLayered) {
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.clearRect(0, 0, target.canvas.width, target.canvas.height);
      target.setTransform(context.getTransform());
    }
    target.save();
    if (clip) target.clip(clip);
    renderChildren(target, group, style, depth);
    target.restore();
    if (!isLayered) return;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha *= opacityShare;
    context.drawImage(target.canvas, 0, 0);
    context.restore();
  };

  /** Paints `top` under its own transform, on a context already scaled to CSS pixels. */
  return (context: CanvasRenderingContext2D, top: SVGGElement) => {
    const placed = top.transform.baseVal.consolidate()?.matrix;
    context.save();
    if (placed) context.transform(placed.a, placed.b, placed.c, placed.d, placed.e, placed.f);
    renderGroup(context, top, readInherited(top, ROOT_STYLE), 0);
    context.restore();
  };
};
