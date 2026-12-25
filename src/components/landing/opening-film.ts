"use client";

import { isSoftwareRendererName, readRendererName } from "@/render/software-renderer";

import { GROUND_GRID_PCT } from "./landing-frames";
import { markSeen } from "./opening-decision";
import { buildStandingFaces, drawFaceLayer } from "./opening-faces";
import { createFloorPainter, type FloorView } from "./opening-floor";
import {
  addSvgElement,
  buildSegments,
  CAMERA,
  clamp,
  easeEdge,
  easeLeave,
  easeOut,
  easeQuart,
  easeSmooth,
  EDGE_SPARK_HALO,
  FLOOR_ALPHA,
  FOCUS_Y_POSITION,
  FOOT,
  formatGridPosition,
  formatGridSize,
  FRONT,
  getLeaveSpeed,
  getNoise,
  getOutSpeed,
  getProgress,
  getStrike,
  HOLD,
  lerp,
  LIGHT,
  LOGO,
  mixHex,
  OPENING,
  SKETCH,
  SMOOTHNESS,
  SPARK_HALO,
  TAPER,
  TAPER_ROUND_FROM_INDEX,
  TENSION,
  TO_FLOOR_RATIO,
  WORDMARK,
  wrapTo,
} from "./opening-numbers";
import { planLeaveRoute, planOutRoute } from "./opening-routes";
import { drawSpark, getPointOn, type Spark } from "./opening-sparks";
import { createSplinters } from "./opening-splinters";
import {
  buildOpeningStage,
  FLOOR_BOX,
  FLOOR_LIGHT_SIZE_UNITS,
  SHADOW_MARGIN_UNITS,
} from "./opening-stage";
import { drawTension } from "./opening-tension";
import { buildTopFrame, getPointAlong, parseWordmarkPoints } from "./opening-top";
import { createTopPainter } from "./opening-top-paint";

import type { PageRect } from "./opening-routes";
import type { BoardLight } from "@/board/light";
import type { Point } from "@/board/projection";

/** A driver that draws on the CPU cannot keep up with the film, so it gets the page at once. */
const isDrawnOnCpu = (): boolean => {
  const gl = document.createElement("canvas").getContext("webgl");
  if (!gl) return true;
  const isSoftware = isSoftwareRendererName(readRendererName(gl));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return isSoftware;
};

/** A light on the floor: where it is, how bright and how large. */
interface LightSpot {
  x: number;
  y: number;
  strength: number;
  size: number;
}

/** A ripple through the grid: where it starts, when, how far it reaches and for how long. */
interface RippleSpec {
  x: number;
  y: number;
  startsAt: number;
  radius: number;
  peak: number;
  seconds: number;
}

/** How long the cover takes to fade: quicker when the film ends early. */
const FADE = { skipped: OPENING.fadeOut, ended: 0.4 };

/** What the board is told of the light, to a thousandth, so that an unchanged light draws nothing. */
const toLightKey = (light: BoardLight) =>
  [light.nodes, light.edges, light.lift]
    .map((levels) => [...levels].map(([id, level]) => `${id}:${level.toFixed(3)}`).join(","))
    .join("|");

/** Where the example is drawn on the page, in viewport pixels, and the node the requests enter at. */
export interface OpeningGeometry {
  entryNodeId: string;
  cards: Record<string, PageRect>;
  edges: { id: string; from: string; to: string; points: Point[] }[];
}

/** What the opening can do once the board has drawn. */
export interface OpeningControls {
  setTraffic: (factor: number) => void;
  setLight: (light: BoardLight | undefined) => void;
  readGeometry: () => OpeningGeometry;
  /** Gives the light and the traffic back to the page, once. */
  releaseBoard: () => void;
}

interface Placement {
  logo: DOMRect;
  getKnobAt: (factor: number) => { x: number; y: number };
  barBottom: number;
}

/**
 * Plays the opening inside the cover the server drew, and hands the page over when it ends.
 *
 * It writes styles straight to the elements on each frame: a React render per frame would cost
 * more than the frame. Every time comes from `OPENING`. Its clock starts once the page's grid is
 * drawn, so the floor lands on the page's lines from the first frame. Returns what stops it.
 */
export const playOpeningFilm = (
  cover: HTMLElement,
  readControls: () => OpeningControls | undefined,
  showBoard: () => void,
): (() => void) => {
  const { segments, perimeter, path: wordmarkPath } = buildSegments();
  const wordmarkPoints = parseWordmarkPoints(wordmarkPath);
  const renderTop = createTopPainter();
  cover.style.animation = "none";
  document.documentElement.dataset.openingFilm = "1";
  cover.style.background = "transparent";
  const pageLogo = document.querySelector<HTMLElement>('[data-landing="logo"]');
  if (pageLogo) pageLogo.style.visibility = "hidden";
  cover.style.pointerEvents = "auto";
  cover.replaceChildren();

  const {
    field,
    pageGrid,
    world,
    plane,
    floorLayer,
    patch,
    drawFloorLight,
    shadow,
    backFaces,
    frontFaces,
    sidePaints,
    topGroup,
    wordmarkShapes,
    faint,
    face,
    rim,
    outline,
    writers,
    hotGroup,
    frontHalo,
    hot,
    white,
    blobs,
    lit,
    frontLength,
    ripples,
    lights,
    sparks,
    splinterCanvas,
    splinterContext,
  } = buildOpeningStage(cover, segments, wordmarkPath);
  const renderFloor = createFloorPainter(patch, shadow);
  world.style.display = "none";
  const buildSpark = (): Spark => {
    const halos = SPARK_HALO.map(([, colour]) =>
      addSvgElement(
        "path",
        { fill: "none", stroke: colour, "stroke-linecap": "round", opacity: 0 },
        sparks,
      ),
    );
    const layers = TAPER.map(([, width, , colour, alpha], index) =>
      addSvgElement(
        "path",
        {
          fill: "none",
          stroke: colour,
          "stroke-width": width,
          "stroke-linecap": index < TAPER_ROUND_FROM_INDEX ? "butt" : "round",
          "data-alpha": alpha,
          opacity: 0,
        },
        sparks,
      ),
    );
    return { halos, layers, length: 0 };
  };
  const leaveSpark = buildSpark();
  const outSpark = buildSpark();
  const nodeArrival = new Map<string, number>();
  const edgeSparks: {
    id: string;
    group: SVGElement;
    path: SVGGeometryElement;
    length: number;
    start: number;
    duration: number;
  }[] = [];

  /**
   * The floor's lines: their cell, and a point on the plane that a line passes through. The floor
   * and the light on it both draw from this, so their lines are the same lines.
   */
  const floorGrid = { cell: 96, origin: { x: FLOOR_BOX.left, y: FLOOR_BOX.top }, lineUnits: 1 };
  const measured = { isDone: false };
  /** What the film has read of the page, and where its clock is. */
  const film = {
    placement: undefined as Placement | undefined,
    geometry: undefined as OpeningGeometry | undefined,
    gridAnchor: undefined as { left: number; top: number; cell: number } | undefined,
    minorShare: 0,
    lastSpark: { x: 0, y: 0 },
    emitCarry: 0,
    elapsed: 0,
    previous: undefined as number | undefined,
    frame: 0,
    isEnded: false,
    isJudged: false,
    sentTraffic: -1,
    sentLightKey: "",
  };
  /** Where the lights and ripples are drawn: behind the page's text, bar and cards once the board gives a place. */
  const layer = { origin: { x: 0, y: 0 } };
  const splinters = createSplinters(splinterCanvas, splinterContext);
  const emitted = {
    knob: false,
    hit: false,
    release: false,
    zeroed: false,
    burst: false,
  };

  const findPlaces = () => {
    const slot = document.querySelector<HTMLElement>('[data-landing="light-slot"]');
    if (slot) {
      if (ripples[0]?.parentElement !== slot) {
        slot.append(...ripples, ...lights.map((entry) => entry.light));
      }
      const rect = slot.getBoundingClientRect();
      layer.origin = { x: rect.left, y: rect.top };
    }
    const logoElement = document.querySelector<HTMLElement>('[data-landing="logo"]');
    const traffic = document.querySelector<HTMLElement>('[data-landing="traffic"]');
    const grid = document.querySelector<HTMLElement>('[data-landing="grid"]');
    const cell = Number(grid?.dataset.cell);
    if (grid && cell > 0) {
      const rect = grid.getBoundingClientRect();
      film.gridAnchor = {
        left: rect.left + Number(grid.dataset.lineX),
        top: rect.top + Number(grid.dataset.lineY),
        cell,
      };
      film.minorShare = Number(grid.dataset.minorShare);
      pageGrid.style.backgroundImage = grid.style.backgroundImage;
      pageGrid.style.backgroundSize = grid.style.backgroundSize;
      pageGrid.style.backgroundPosition = grid.style.backgroundPosition;
    }
    if (!logoElement || !traffic) {
      film.placement = undefined;
      return;
    }
    const trafficRect = traffic.getBoundingClientRect();
    const trafficMax = Number(traffic.dataset.max);
    const bar = traffic.closest<HTMLElement>('[data-landing="bar"]');
    film.placement = {
      logo: logoElement.getBoundingClientRect(),
      getKnobAt: (factor) => ({
        x: trafficRect.left + (trafficRect.width * factor) / trafficMax,
        y: trafficRect.top + trafficRect.height / 2,
      }),
      barBottom: bar?.getBoundingClientRect().bottom ?? trafficRect.bottom + 24,
    };
  };

  /**
   * Reads every place the light goes to, once the board has drawn: the knob, the logo and the
   * cards. A place that is missing ends the film, rather than send the light somewhere else.
   */
  const refreshPlaces = () => {
    const controls = readControls();
    if (!controls) return false;
    findPlaces();
    film.geometry = controls.readGeometry();
    if (!film.placement || !findEntryCard()) {
      finish(FADE.skipped);
      return false;
    }
    buildRoutes();
    buildEdgeSparks();
    measured.isDone = true;
    return true;
  };

  const findEntryCard = () => film.geometry?.cards[film.geometry.entryNodeId];

  const setSparkPath = (spark: Spark, d: string) => {
    [...spark.halos, ...spark.layers].forEach((layer) => layer.setAttribute("d", d));
    spark.length = spark.layers[0]?.getTotalLength() ?? 0;
  };

  const buildRoutes = () => {
    if (!film.placement) return;
    const { logo } = film.placement;
    const foot = {
      x: logo.left + (FOOT.x / WORDMARK.width) * logo.width,
      y: logo.top + (FOOT.y / WORDMARK.height) * logo.height,
    };
    const knob = film.placement.getKnobAt(0);
    setSparkPath(leaveSpark, planLeaveRoute(foot, knob));
    const card = findEntryCard();
    if (!card) return;
    setSparkPath(
      outSpark,
      planOutRoute(film.placement.getKnobAt(1), film.placement.barBottom, card),
    );
  };

  const buildEdgeSparks = () => {
    if (!film.geometry) return;
    const { entryNodeId } = film.geometry;
    edgeSparks.forEach((spark) => spark.group.remove());
    edgeSparks.length = 0;
    const reachedAt = new Map<string, number>([[entryNodeId, 0]]);
    const pending = [...film.geometry.edges];
    const budget = { left: pending.length * pending.length + 1 };
    while (pending.length > 0 && budget.left > 0) {
      budget.left -= 1;
      const index = pending.findIndex((edge) => reachedAt.has(edge.from));
      if (index < 0) break;
      const [edge] = pending.splice(index, 1);
      if (!edge) break;
      const d = `M${edge.points.map((point) => `${point.x} ${point.y}`).join("L")}`;
      const group = addSvgElement(
        "g",
        { fill: "none", "stroke-linecap": "round", opacity: 0 },
        sparks,
      );
      EDGE_SPARK_HALO.forEach(([extraWidth, colour, alpha]) =>
        addSvgElement(
          "path",
          { d, stroke: colour, "stroke-width": LIGHT.small.width + extraWidth, opacity: alpha },
          group,
        ),
      );
      const path = addSvgElement(
        "path",
        { d, stroke: "#fff", "stroke-width": LIGHT.small.width },
        group,
      );
      const length = path.getTotalLength();
      const start = (reachedAt.get(edge.from) ?? 0) + (edge.from === entryNodeId ? 0 : 0.05);
      const duration = 0.13 + length / 980;
      edgeSparks.push({ id: edge.id, group, path, length, start, duration });
      const arrival = start + duration;
      if (!reachedAt.has(edge.to) || (reachedAt.get(edge.to) ?? 0) > arrival)
        reachedAt.set(edge.to, arrival);
    }
    nodeArrival.clear();
    reachedAt.forEach((arrival, id) => nodeArrival.set(id, id === entryNodeId ? -0.12 : arrival));
  };

  /** The cards and edges lit so far: each card as its request arrives, each edge as its request runs. */
  const buildLight = (time: number, lift: number): BoardLight => {
    const since = time - OPENING.hit - 0.12;
    const nodes = new Map(
      [...nodeArrival].map(([id, arrival]) => [
        id,
        easeSmooth((since - arrival) / OPENING.cardLight),
      ]),
    );
    const edges = new Map(
      edgeSparks.map((spark) => [spark.id, easeSmooth((since - spark.start) / spark.duration)]),
    );
    const lifts = film.geometry ? [[film.geometry.entryNodeId, lift] as const] : [];
    return { nodes, edges, lift: new Map(lifts) };
  };

  const showLight = (index: number, { x, y, strength, size }: LightSpot) => {
    const entry = lights[index];
    if (!entry) return;
    if (strength <= 0.01) {
      entry.light.style.display = "none";
      return;
    }
    entry.light.style.display = "";
    const [left, top] = [x - size / 2 - layer.origin.x, y - size / 2 - layer.origin.y];
    Object.assign(entry.light.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${size}px`,
      height: `${size}px`,
      opacity: String(strength),
    });
    if (film.gridAnchor) {
      const wrap = wrapTo(film.gridAnchor.cell);
      entry.lines.style.backgroundSize = formatGridSize(film.gridAnchor.cell);
      entry.lines.style.backgroundPosition = formatGridPosition(
        wrap(film.gridAnchor.left - layer.origin.x - left),
        wrap(film.gridAnchor.top - layer.origin.y - top),
      );
    }
  };

  const playRipple = (
    index: number,
    { x, y, startsAt, radius, peak, seconds }: RippleSpec,
    time: number,
  ) => {
    const ripple = ripples[index];
    if (!ripple) return;
    const u = clamp((time - startsAt) / seconds);
    if (!(u > 0 && u < 1)) {
      ripple.style.display = "none";
      return;
    }
    const reach = 16 + radius * (1 - (1 - u) ** 2.2);
    const width = 34 + 70 * u;
    const stop = (share: number) => Math.max(0, 100 - (share * width) / reach).toFixed(1);
    const [left, top] = [x - reach - layer.origin.x, y - reach - layer.origin.y];
    Object.assign(ripple.style, {
      display: "block",
      left: `${left.toFixed(0)}px`,
      top: `${top.toFixed(0)}px`,
      width: `${(2 * reach).toFixed(0)}px`,
      height: `${(2 * reach).toFixed(0)}px`,
      opacity: String(peak * (1 - u) ** 1.1),
      maskImage: `radial-gradient(circle ${reach.toFixed(0)}px at 50% 50%, transparent ${stop(190)}%, #0009 ${stop(95)}%, #000 ${stop(46)}%, transparent 100%)`,
    });
    if (film.gridAnchor) {
      const wrap = wrapTo(film.gridAnchor.cell);
      ripple.style.backgroundSize = formatGridSize(film.gridAnchor.cell);
      ripple.style.backgroundPosition = formatGridPosition(
        wrap(film.gridAnchor.left - layer.origin.x - Math.round(left)),
        wrap(film.gridAnchor.top - layer.origin.y - Math.round(top)),
      );
    }
  };

  const playFrame = (time: number, step: number) => {
    const controls = readControls();
    const isBeforeKnob = controls && !emitted.zeroed && time < OPENING.knob;
    if (isBeforeKnob) {
      emitted.zeroed = true;
      controls.setTraffic(0);
    }
    const isUnmeasured = controls && !measured.isDone;
    if (isUnmeasured && !refreshPlaces()) return;

    const scale = Math.min(window.innerWidth / SKETCH.width, window.innerHeight / SKETCH.height);
    const drawn =
      0.6 * easeSmooth(getProgress(time, OPENING.draw)) +
      0.4 * clamp(getProgress(time, OPENING.draw));
    const lowered = 1 - easeSmooth(getProgress(time, OPENING.lower));
    const placed = easeQuart(getProgress(time, OPENING.place));
    const turnEnd = OPENING.camera[3];

    const lift = (CAMERA.lift(time) + 34.36 * easeSmooth((time - 2.35) / 0.9)) * scale;
    const turnAnchor = { x: window.innerWidth / 2, y: window.innerHeight / 2 + lift };
    const turnScale = scale * CAMERA.scale(time);
    const logoRect = film.placement?.logo;
    const placedScale = logoRect ? logoRect.width / LOGO.width : turnScale;
    const placedAnchor = logoRect
      ? { x: logoRect.left + logoRect.width / 2, y: logoRect.top + logoRect.height / 2 }
      : turnAnchor;
    const anchor = {
      x: lerp(turnAnchor.x, placedAnchor.x, placed),
      y: lerp(turnAnchor.y, placedAnchor.y, placed),
    };
    const planeScale = turnScale * (placedScale / turnScale) ** placed;
    const tilt = CAMERA.tilt(time);
    const yaw = CAMERA.yaw(time);
    const perspectiveDistance = 6000 * scale;
    const planeTransform = `translate(${anchor.x}px, ${anchor.y}px) scale3d(${planeScale}, ${planeScale}, ${planeScale}) rotateX(${tilt}deg) rotateZ(${yaw}deg) translate(${-CAMERA.focusX(time)}px, ${-FOCUS_Y_POSITION}px)`;
    world.style.perspective = `${perspectiveDistance}px`;
    world.style.perspectiveOrigin = `${anchor.x}px ${anchor.y}px`;
    plane.style.transform = planeTransform;

    const isFlat = time > turnEnd;
    const floorShown = (0.4 + 0.6 * easeSmooth((time - 0.6) / 2)) * easeSmooth(time / 0.8);
    const turned = easeSmooth((time - OPENING.camera[2]) / (turnEnd - OPENING.camera[2]));
    const thinned = 1 / floorGrid.lineUnits;
    const majorAlpha = lerp(FLOOR_ALPHA.major * thinned, GROUND_GRID_PCT.major, turned);
    const minorAlpha = lerp(
      FLOOR_ALPHA.minor * thinned,
      Math.round(GROUND_GRID_PCT.minor * film.minorShare),
      turned,
    );
    const floorView: FloorView = {
      grid: { cellUnits: floorGrid.cell, lineUnits: floorGrid.lineUnits, origin: floorGrid.origin },
      majorAlphaShare: isFlat ? 0 : (floorShown * majorAlpha) / 100,
      minorAlphaShare: isFlat ? 0 : (floorShown * minorAlpha) / 100,
      pool: { leftUnits: -500, topUnits: -480, widthUnits: 2200, heightUnits: 1240, alphaShare: 0 },
      shadow: { leftUnits: 0, topUnits: 0, widthUnits: 0, heightUnits: 0, alphaShare: 0 },
    };
    if (film.gridAnchor && !isFlat) {
      const endScale = scale * CAMERA.scale(turnEnd);
      const cell = film.gridAnchor.cell / endScale;
      const centre = { x: window.innerWidth / 2, y: window.innerHeight / 2 + 34.36 * scale };
      const wrap = wrapTo(film.gridAnchor.cell);
      floorGrid.cell = cell;
      floorGrid.lineUnits = 1 / endScale;
      floorGrid.origin = {
        x: CAMERA.focusX(turnEnd) + wrap(film.gridAnchor.left - centre.x) / endScale,
        y: FOCUS_Y_POSITION + wrap(film.gridAnchor.top - centre.y) / endScale,
      };
    }
    pageGrid.style.opacity = isFlat ? "1" : "0";

    if (time >= OPENING.pageShown) document.documentElement.dataset.openingPage = "1";
    const appeared = easeSmooth(getProgress(time, OPENING.page));
    field.style.opacity = String(1 - appeared);
    field.style.display = appeared >= 1 ? "none" : "";
    cover.style.pointerEvents = time < OPENING.page.at ? "auto" : "none";

    const writerPoint = getPointAlong(wordmarkPoints, clamp(drawn)).point;
    const writer = { x: writerPoint.x * TO_FLOOR_RATIO, y: writerPoint.y * TO_FLOOR_RATIO };
    const lamp = easeSmooth(time / 0.5) * (1 - easeSmooth((time - 2.05) / 0.7));
    const patchAt = {
      x: writer.x - FLOOR_LIGHT_SIZE_UNITS / 2,
      y: writer.y - FLOOR_LIGHT_SIZE_UNITS / 2,
    };
    const isLampOn = lamp > 0.002;
    if (isLampOn) {
      drawFloorLight(patchAt.x, patchAt.y, { ...floorGrid.origin, cell: floorGrid.cell });
      floorView.light = {
        leftUnits: patchAt.x,
        topUnits: patchAt.y,
        widthUnits: patch.width,
        heightUnits: patch.height,
        alphaShare: lamp * 0.6,
      };
      const glowAt = { leftUnits: writer.x - 500, topUnits: writer.y - 500 };
      floorView.glow = { ...glowAt, widthUnits: 1000, heightUnits: 1000, alphaShare: lamp };
    }

    const whiteNow = clamp((time - 2.92) / 0.33);
    faint.setAttribute("opacity", String(0.1 * easeSmooth((time - 0.5) / 1.2)));
    writers.forEach(({ spark }) => {
      spark.setAttribute(
        "opacity",
        String(
          time < 0.25
            ? 0
            : 1 - easeSmooth((time - OPENING.draw.at - OPENING.draw.for - 0.05) / 0.4),
        ),
      );
    });

    const up = easeSmooth((time - 1.05) / 1.05);
    const height = LOGO.block * up * lowered;
    const wallHeight = LOGO.block * easeSmooth((time - 0.12) / 0.25);
    const wallAlpha = 1 - easeSmooth(getProgress(time, OPENING.wallOut));
    const yawRadians = (yaw * Math.PI) / 180;
    const faces = buildStandingFaces({
      segments,
      sidePaints,
      view: { x: Math.sin(yawRadians), y: Math.cos(yawRadians) },
      blockHeightUnits: height,
      wallHeightUnits: wallHeight,
      wallOpacityShare: wallAlpha,
      drawnLengthUnits: drawn * perimeter,
    });
    const projection = {
      plane: new DOMMatrix(planeTransform),
      distanceUnits: perspectiveDistance,
      origin: anchor,
    };
    drawFaceLayer(backFaces, projection, faces.behindTop);
    const drawFront = () =>
      drawFaceLayer(frontFaces, projection, faces.inFrontOfTop, (context) =>
        renderTop(context, topGroup),
      );
    const top = buildTopFrame({
      projection,
      liftUnits: height + 0.3,
      points: wordmarkPoints,
      drawnShare: clamp(drawn),
    });
    topGroup.setAttribute("transform", top.transform);
    wordmarkShapes.forEach((shape) => shape.setAttribute("d", top.path));
    outline.setAttribute("stroke-dashoffset", String(1000 * (1 - top.drawnPathShare)));
    writers.forEach(({ spark, length }) =>
      spark.setAttribute("stroke-dashoffset", String(length - 1000 * top.drawnPathShare)),
    );
    floorView.pool.alphaShare = 0.95 * up * lowered;
    floorView.shadow = {
      leftUnits: (-46 * height) / LOGO.block - SHADOW_MARGIN_UNITS,
      topUnits: (-19 * height) / LOGO.block - SHADOW_MARGIN_UNITS,
      widthUnits: shadow.width,
      heightUnits: shadow.height,
      alphaShare: 0.85 * up * lowered,
    };
    drawFaceLayer(floorLayer, projection, [], (context) =>
      renderFloor(context, projection, floorView),
    );
    face.setAttribute("opacity", String(easeSmooth((time - 1.05) / 0.35)));
    face.setAttribute(
      "fill",
      mixHex("#6b9fd4", "#2c4e73", easeSmooth(getProgress(time, OPENING.dim))),
    );
    rim.setAttribute("opacity", String(easeSmooth((time - 1.9) / 0.25) * (1 - whiteNow)));
    const outlineFade = time > 1.85 ? 1 - easeSmooth((time - 1.85) / 0.25) : 1;
    const outlineAlpha = outlineFade * (1 - whiteNow);
    outline.setAttribute("opacity", String(outlineAlpha));

    const frontProgress = clamp(getProgress(time, OPENING.front));
    const frontEased = 0.82 * frontProgress + 0.18 * frontProgress ** 2;
    const frontAt = frontEased * (frontLength + 140);
    hotGroup.style.opacity = String(
      frontProgress > 0
        ? easeSmooth(frontProgress / 0.08) * (1 - easeSmooth((time - 4.1) / 0.16))
        : 0,
    );
    const hotTail = Math.max(0, frontAt - FRONT.length - 420);
    frontHalo.forEach((path) => {
      path.setAttribute(
        "stroke-dasharray",
        `${Math.max(0.01, frontAt - hotTail)} ${frontLength * 3}`,
      );
      path.setAttribute("stroke-dashoffset", String(-hotTail));
    });
    hot.forEach(({ path, back }) => {
      const head = Math.max(0, frontAt - back);
      path.setAttribute("stroke-dasharray", `${Math.max(0.01, head - hotTail)} ${frontLength * 3}`);
      path.setAttribute("stroke-dashoffset", String(-hotTail));
    });
    const behind = Math.max(0, Math.min(frontLength, frontAt - FRONT.length - 300));
    white.setAttribute("stroke-dasharray", `${behind} ${frontLength * 3}`);
    white.setAttribute("opacity", behind > 5 ? "1" : "0");
    blobs.forEach(({ path, at }) =>
      path.setAttribute("opacity", String(easeSmooth((behind / frontLength - at + 0.01) / 0.07))),
    );
    lit.setAttribute("opacity", String(easeSmooth(getProgress(time, OPENING.lit))));
    const isLogoHandedOver = time > OPENING.leave.at + 0.32;
    world.style.display = isLogoHandedOver ? "none" : "";
    if (pageLogo) pageLogo.style.visibility = isLogoHandedOver ? "" : "hidden";

    if (!film.placement) {
      drawFront();
      return;
    }
    const { logo: logoBox } = film.placement;
    const toPage = (x: number, y: number) => ({
      x: logoBox.left + (x / WORDMARK.width) * logoBox.width,
      y: logoBox.top + (y / WORDMARK.height) * logoBox.height,
    });
    const foot = toPage(FOOT.x, FOOT.y);
    const leaveEnd = OPENING.leave.at + OPENING.leave.for;
    const outEnd = OPENING.out.at + OPENING.out.for;
    const leaveProgress = getProgress(time, OPENING.leave);
    const outProgress = getProgress(time, OPENING.out);
    drawSpark(leaveSpark, {
      progress: easeLeave(leaveProgress),
      speed: getLeaveSpeed(leaveProgress),
      startsAt: OPENING.leave.at,
      endsAt: leaveEnd,
      time,
      widthFactor: TENSION.thickness * lerp(2.7, 1.6, easeSmooth(leaveProgress / 0.55)),
    });
    drawSpark(outSpark, {
      progress: easeOut(outProgress),
      speed: getOutSpeed(outProgress),
      startsAt: OPENING.out.at,
      endsAt: outEnd,
      time,
      widthFactor: 1.6 * TENSION.thickness,
    });

    const place = film.placement;
    const findLeadingLight = (): { at: { x: number; y: number }; strength: number } => {
      if (time > 3.74 && time <= OPENING.leave.at) {
        const point = white.getPointAtLength(frontLength * frontEased);
        const strength = 0.6 * easeSmooth((time - 3.74) / 0.1) + 0.4 * frontEased;
        return { at: toPage(point.x, point.y), strength };
      }
      if (time > OPENING.leave.at && time < leaveEnd)
        return { at: getPointOn(leaveSpark, easeLeave(leaveProgress)), strength: 1 };
      if (time >= leaveEnd && time < OPENING.out.at)
        return { at: place.getKnobAt(getStrike(time - OPENING.knob)), strength: 1 };
      if (time >= OPENING.out.at && time < OPENING.hit + 0.6) {
        const strength = 1 - easeSmooth((time - OPENING.hit) / 0.6);
        return { at: getPointOn(outSpark, easeOut(outProgress)), strength };
      }
      return { at: { x: 0, y: 0 }, strength: 0 };
    };
    const leading = findLeadingLight();
    const sparkAt = leading.at;
    showLight(0, {
      ...sparkAt,
      strength: leading.strength * LIGHT.big.strength,
      size: LIGHT.big.size,
    });

    const isFlying =
      (time > 3.78 && time < leaveEnd) || (time > OPENING.out.at && time < OPENING.hit);
    const seconds = Math.max(step, 0.001);
    const [vx, vy] = [
      (sparkAt.x - film.lastSpark.x) / seconds,
      (sparkAt.y - film.lastSpark.y) / seconds,
    ];
    if (isFlying && Math.hypot(vx, vy) < 4000) {
      const count = film.emitCarry + step * 62;
      film.emitCarry = count % 1;
      splinters.addSpray({
        x: sparkAt.x,
        y: sparkAt.y,
        vx: vx * 0.5,
        vy: vy * 0.5,
        count: Math.floor(count),
        speed: 46,
      });
    }
    film.lastSpark = sparkAt;

    const isKnobSwinging = controls && time >= OPENING.knob && time < OPENING.knob + 1.2;
    if (isKnobSwinging) {
      const traffic = Math.round(Math.max(0, getStrike(time - OPENING.knob)) * 100) / 100;
      const isNewTraffic = traffic !== film.sentTraffic;
      film.sentTraffic = traffic;
      if (isNewTraffic) controls.setTraffic(traffic);
    }
    if (time >= OPENING.knob && !emitted.knob) {
      emitted.knob = true;
      const knob = film.placement.getKnobAt(0);
      splinters.addSpray({ x: knob.x, y: knob.y, vx: 40, vy: -60, count: 9, speed: 120 });
    }
    const card = findEntryCard();
    const isHitNow = time >= OPENING.hit && !emitted.hit && card;
    if (isHitNow) {
      emitted.hit = true;
      splinters.addSpray({
        x: (card.left + card.right) / 2,
        y: card.top - 6,
        vx: 0,
        vy: -70,
        count: 8,
        speed: 110,
      });
    }
    const startBurst = () => {
      if (emitted.burst) return;
      emitted.burst = true;
      splinters.addSpray({
        x: foot.x,
        y: foot.y,
        vx: -420,
        vy: -10,
        count: Math.round(16 * TENSION.strength),
        speed: 150,
      });
    };
    const isTensionDrawn = time >= OPENING.tension && time < OPENING.leave.at + 0.4;
    const isSplintering = isTensionDrawn || !splinters.isEmpty();
    if (isSplintering || splinterCanvas.style.display !== "none") splinters.advance(step);
    splinterCanvas.style.display = isSplintering ? "" : "none";
    const charge =
      splinterContext && isTensionDrawn
        ? drawTension(splinterContext, time, foot, sparkAt, startBurst)
        : 0;
    const shake = charge * 7;
    const tick = Math.floor(time * 38);
    const shakeTransform =
      charge > 0.02
        ? `translate(${((getNoise(tick * 3.1) - 0.5) * shake).toFixed(2)} ${((getNoise(tick * 4.7) - 0.5) * shake).toFixed(2)}) `
        : "";
    if (shakeTransform) topGroup.setAttribute("transform", `${shakeTransform}${top.transform}`);
    const isBoardLit = controls && film.geometry;
    if (isBoardLit) {
      const sinceHit = time - OPENING.hit;
      const bounce =
        sinceHit > 0 && sinceHit < 0.8
          ? -5 * Math.exp(-7.5 * sinceHit) * Math.sin(19 * sinceHit)
          : 0;
      const light = buildLight(time, bounce);
      const lightKey = toLightKey(light);
      const isNewLight = lightKey !== film.sentLightKey;
      film.sentLightKey = lightKey;
      if (isNewLight) controls.setLight(light);
    }

    playRipple(
      0,
      {
        ...foot,
        startsAt: OPENING.leave.at - 0.01,
        radius: 520,
        peak: LIGHT.logoRipple,
        seconds: 1.15,
      },
      time,
    );
    const knobRest = film.placement.getKnobAt(0);
    playRipple(
      1,
      {
        ...knobRest,
        startsAt: OPENING.knob,
        radius: LIGHT.ripple.radius,
        peak: LIGHT.ripple.strength,
        seconds: 0.95 * LIGHT.ripple.length,
      },
      time,
    );
    if (card)
      playRipple(
        2,
        {
          x: (card.left + card.right) / 2,
          y: card.top + (card.bottom - card.top) * 0.4,
          startsAt: OPENING.hit,
          radius: LIGHT.ripple.radius * 0.87,
          peak: LIGHT.ripple.strength,
          seconds: 0.95 * LIGHT.ripple.length,
        },
        time,
      );

    edgeSparks.forEach((spark, i) => {
      const u = (time - OPENING.hit - 0.12 - spark.start) / spark.duration;
      const isOn = u > 0 && u < 1;
      spark.group.setAttribute("stroke-dasharray", `${LIGHT.small.length} ${spark.length * 3}`);
      spark.group.setAttribute(
        "stroke-dashoffset",
        String(LIGHT.small.length - (spark.length + LIGHT.small.length * 0.4) * easeEdge(u)),
      );
      spark.group.setAttribute("opacity", isOn ? "1" : "0");
      const isGlowing = u > 0 && u < 1.5;
      if (!isGlowing) {
        showLight(i + 1, { x: 0, y: 0, strength: 0, size: LIGHT.small.size });
        return;
      }
      const point = spark.path.getPointAtLength(spark.length * easeEdge(u));
      showLight(i + 1, {
        x: point.x,
        y: point.y,
        strength: LIGHT.small.strength * easeSmooth(u / 0.15) * (1 - easeSmooth((u - 1) / 0.5)),
        size: LIGHT.small.size,
      });
    });

    drawFront();
  };

  const getLastRequestEnd = () =>
    edgeSparks.reduce((latest, spark) => Math.max(latest, spark.start + spark.duration), 0);
  const getEndTime = () => OPENING.hit + 0.12 + Math.max(1.2, getLastRequestEnd() + 0.4);

  const frameGaps: number[] = [];
  const hold = { startedAt: undefined as number | undefined, settledFrames: 0, isOver: false };
  const clock = { startedAt: undefined as number | undefined };

  const releaseBoardOnce = () => {
    const controls = readControls();
    if (!controls || emitted.release) return;
    emitted.release = true;
    controls.releaseBoard();
  };

  const finish = (fadeSeconds: number) => {
    if (film.isEnded) return;
    film.isEnded = true;
    markSeen();
    showBoard();
    document.documentElement.dataset.openingPage = "1";
    if (pageLogo) pageLogo.style.visibility = "";
    cancelAnimationFrame(film.frame);
    removeListeners();
    cover.style.pointerEvents = "none";
    cover.style.transition = `opacity ${fadeSeconds}s`;
    cover.style.opacity = "0";
    window.setTimeout(() => {
      cover.replaceChildren();
      ripples.forEach((ripple) => ripple.remove());
      lights.forEach((entry) => entry.light.remove());
      delete document.documentElement.dataset.opening;
      delete document.documentElement.dataset.openingPage;
      delete document.documentElement.dataset.openingFilm;
    }, 450);
    const releaseBoardWhenReady = () => {
      if (readControls()) releaseBoardOnce();
      else window.setTimeout(releaseBoardWhenReady, 100);
    };
    releaseBoardWhenReady();
  };

  const advanceFilm = (now: number) => {
    if (!film.gridAnchor) findPlaces();
    if (!film.gridAnchor) {
      film.frame = requestAnimationFrame(advanceFilm);
      return;
    }
    const startedAt = clock.startedAt ?? now;
    clock.startedAt = startedAt;
    const step = film.previous === undefined ? 0 : Math.min(0.1, (now - film.previous) / 1000);
    if (film.previous !== undefined) {
      const realSeconds = (now - startedAt) / 1000;
      if (realSeconds > SMOOTHNESS.from && realSeconds < SMOOTHNESS.to)
        frameGaps.push(now - film.previous);
      if (realSeconds >= SMOOTHNESS.to && !film.isJudged) {
        film.isJudged = true;
        const sorted = [...frameGaps].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)] ?? Infinity;
        const isSlow =
          sorted.length < SMOOTHNESS.fewestFrames || median > SMOOTHNESS.slowestMedianMs;
        if (isSlow) {
          finish(FADE.skipped);
          return;
        }
      }
    }
    const gapMs = film.previous === undefined ? 0 : now - film.previous;
    const isHeld = !hold.isOver && film.elapsed + step >= OPENING.hold;
    film.previous = now;
    if (isHeld) {
      if (hold.startedAt === undefined) {
        hold.startedAt = now;
        document.documentElement.dataset.openingPage = "1";
        film.elapsed = OPENING.hold;
        playFrame(film.elapsed, 0);
        showBoard();
      }
      const isDrawn = readControls() !== undefined;
      hold.settledFrames = isDrawn && gapMs < HOLD.settledFrameMs ? hold.settledFrames + 1 : 0;
      hold.isOver = hold.settledFrames >= HOLD.settledFrames;
      if (!hold.isOver && now - hold.startedAt > HOLD.longestMs) {
        finish(FADE.skipped);
        return;
      }
      film.frame = requestAnimationFrame(advanceFilm);
      return;
    }
    film.elapsed += step;
    playFrame(film.elapsed, step);
    if (film.elapsed >= OPENING.hit + 0.12 + getLastRequestEnd() && film.geometry)
      releaseBoardOnce();
    if (film.elapsed >= getEndTime()) {
      finish(FADE.ended);
      return;
    }
    film.frame = requestAnimationFrame(advanceFilm);
  };

  const handleVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(film.frame);
      return;
    }
    film.previous = undefined;
    if (!film.isEnded) film.frame = requestAnimationFrame(advanceFilm);
  };
  const handleResize = () => {
    if (measured.isDone) refreshPlaces();
    else findPlaces();
  };
  const finishNow = () => finish(FADE.skipped);
  const skipEvents = ["pointerdown", "wheel", "keydown", "touchstart"] as const;
  skipEvents.forEach((name) =>
    window.addEventListener(name, finishNow, { capture: true, passive: true }),
  );
  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener("resize", handleResize);
  function removeListeners() {
    skipEvents.forEach((name) => window.removeEventListener(name, finishNow, { capture: true }));
    document.removeEventListener("visibilitychange", handleVisibility);
    window.removeEventListener("resize", handleResize);
  }

  if (isDrawnOnCpu()) finish(FADE.skipped);
  else film.frame = requestAnimationFrame(advanceFilm);

  return () => {
    cancelAnimationFrame(film.frame);
    removeListeners();
  };
};
