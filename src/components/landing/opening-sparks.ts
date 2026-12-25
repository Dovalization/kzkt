import { clamp, easeSmooth, LIGHT, SPARK_HALO, TAPER, TAPER_GLOW_INDEX } from "./opening-numbers";

/** A tapered light on a path: its glow strokes, its layers from tail to head, and the path's length. */
export interface Spark {
  halos: SVGGeometryElement[];
  layers: SVGGeometryElement[];
  length: number;
}

/** Where a spark is along its path at this moment, and when it shows. */
interface SparkMoment {
  progress: number;
  speed: number;
  startsAt: number;
  endsAt: number;
  time: number;
  widthFactor: number;
}

export const drawSpark = (
  spark: Spark,
  { progress, speed, startsAt, endsAt, time, widthFactor }: SparkMoment,
) => {
  const gone = easeSmooth((time - endsAt) / 0.16);
  const isShowing = time > startsAt && gone < 1;
  spark.layers.forEach((layer, index) => {
    const [length, width, back, , alpha] = TAPER[index] ?? [0, 0, 0, "", 0];
    if (!isShowing) {
      layer.setAttribute("opacity", "0");
      return;
    }
    const tail = length * LIGHT.big.tail;
    const head = Math.max(0, progress * spark.length - back);
    const end = Math.max(0, head - tail * (0.22 + 1.05 * speed) + tail * gone);
    layer.setAttribute("opacity", String(alpha * (1 - gone * 0.6)));
    layer.setAttribute("stroke-dasharray", `${Math.max(0.01, head - end)} ${spark.length * 3}`);
    layer.setAttribute("stroke-dashoffset", String(-end));
    layer.setAttribute("stroke-width", String(width * LIGHT.big.thickness * widthFactor));
  });
  const glowLayer = spark.layers[TAPER_GLOW_INDEX];
  const [, glowWidth] = TAPER[TAPER_GLOW_INDEX] ?? [0, 0];
  spark.halos.forEach((halo, index) => {
    const [extraWidth, , alpha] = SPARK_HALO[index] ?? [0, "", 0];
    const glowOpacity = Number(glowLayer?.getAttribute("opacity") ?? 0);
    halo.setAttribute("opacity", isShowing ? String(alpha * glowOpacity) : "0");
    if (!isShowing || !glowLayer) return;
    halo.setAttribute("stroke-dasharray", glowLayer.getAttribute("stroke-dasharray") ?? "0 1");
    halo.setAttribute("stroke-dashoffset", glowLayer.getAttribute("stroke-dashoffset") ?? "0");
    halo.setAttribute(
      "stroke-width",
      String(glowWidth * LIGHT.big.thickness * widthFactor + extraWidth),
    );
  });
};

export const getPointOn = (spark: Spark, progress: number) => {
  const layer = spark.layers[0];
  if (!layer || spark.length === 0) return { x: 0, y: 0 };
  const point = layer.getPointAtLength(spark.length * clamp(progress));
  return { x: point.x, y: point.y };
};
