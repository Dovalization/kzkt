"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";

import { GRID_MAJOR_EVERY, GRID_STEP } from "@/board/grid";
import { buildProjector } from "@/board/projection";
import { cn } from "@/shared/utils/cn";

import {
  buildStopCamera,
  buildStopLight,
  buildStopShade,
  DEMO_STOPS,
  END_STOP_INDEX,
  findStopSubjects,
  type FrameInput,
  getDrawnPlaces,
  GRID_ALPHA,
  HERO_TOP_STYLE,
  mixCamera,
  mixLight,
  type StopSubjects,
  TEXT_SIDE,
  toHeroBarOffset,
  toShadeBackground,
  toStopSubject,
} from "./landing-frames";
import { buildStopWords, QUIET_HEADLINES, type StopWords } from "./landing-story-words";
import { isOpeningOnTime, isOpeningWanted } from "./opening-decision";
import { type OpeningControls, playOpeningFilm } from "./opening-film";
import { createBoardShare, type HandedBack } from "./opening-hand-over";
import { useLandingStory } from "./use-landing-story";

import type { LandingExample } from "./landing-example";
import type { StageControls } from "./landing-stage";
import type { LandingStory } from "./landing-story";
import type { BoardLight } from "@/board/light";
import type { Camera } from "@/board/projection";
import type { Design } from "kzkt/design/design";

const LandingStage = dynamic(
  () => import("./landing-stage").then((module) => module.LandingStage),
  {
    ssr: false,
  },
);

/** How long the camera takes to reach each stop, in milliseconds; a move back is quicker. */
const MOVE_MS: Record<number, number> = { 0: 900, 1: 1200, 2: 950, 3: 1050, 4: 1900 };
const BACK_MS = 800;
/** The traffic at the hero, and at every stop of the demo: today's, then five times it. */
const CALM_TRAFFIC = 1;
const STORM_TRAFFIC = 5;
/** The traffic rises in half steps while the camera moves: each step is a solve. */
const TRAFFIC_STEP = 0.5;
/** After the opening, the traffic rises once by itself past the first break, and comes back. */
const RISE = { from: 1, to: 5, ms: 5000 };
/** The board goes on from the opening's last light and traffic to the stop's in this long. */
const HAND_BACK_MS = 400;
/** A flick moves once its wheel travel passes this, and its tail is spent until a pause this long. */
const FLICK_PX = 20;
const FLICK_GAP_MS = 160;
const FLICK_LOCK_MS = 650;
const LINE_PX = 16;
/** A new flick waits until the scroll reaches its stop, or this long past the lock. */
const SETTLE_MS = 900;
const SETTLED_PX = 2;
/**
 * The way out, as shares of its move: the camera pulls back to the whole board at full light,
 * the board stands with a slow drift, then it goes dark, and only then the ending's text comes.
 */
const END_PULL_SHARE = 0.53;
const END_DARK_FROM = 0.66;
const END_DRIFT_RATIO = 0.025;
/** A board coming back from the dark ending takes this share of its move to light up. */
const BOARD_RETURN_SHARE = 0.5;
/** The ground darkens to its end, and the grid fades with it; the ending's dark is the larger part. */
const GROUND_FROM = { red: 12, green: 14, blue: 26 };
const GROUND_TO = { red: 3, green: 4, blue: 9 };
const DARK_SHARE = { boardGone: 0.3, scroll: 0.7 };
const GRID_FADE = { boardGone: 0.5, scroll: 0.72 };
const MINOR_SPACING_PX = { hidden: 10, full: 22 };

/** When, as a share of the camera's move, the old shadow goes, the new one comes, and the text comes. */
interface Cue {
  shadeOut: number;
  shadeIn: number;
  text: number;
}
const CUE: Cue = { shadeOut: 0, shadeIn: 0.3, text: 0.54 };
/** The ending's text waits until its board is dark. */
const END_CUE: Cue = { shadeOut: 0, shadeIn: 0.3, text: 1 };
/** The third stop starts its camera later, so its shadow and its text wait too. */
const LATE_CUE: Cue = { shadeOut: 0.28, shadeIn: 0.5, text: 0.74 };
const SHADE_FADE = 0.42;

const toEased = (value: number) => {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped * clamped * (3 - 2 * clamped);
};

const STOP_NAMES = [
  "What breaks first?",
  ...QUIET_HEADLINES,
  "What breaks first in yours?",
] as const;

interface Move {
  stop: number;
  startedAt: number;
  durationMs: number;
  fromCamera: Camera;
  toCamera: Camera;
  fromLight: BoardLight;
  toLight: BoardLight;
  fromTraffic: number;
  toTraffic: number;
  fromBoardOpacity: number;
  fromBarOffset: number;
  toBarOffset: number;
  cue: Cue;
  /** The move that takes the board over from the opening, which mixes the hero's light too. */
  isHandBack?: boolean;
}

interface ShadeLayer {
  stop: number;
  opacity: number;
  startOpacity: number;
}

interface LandingScrollProps {
  example: LandingExample;
  hero: ReactNode;
  ending: ReactNode;
}

interface StopSectionProps {
  stop: number;
  words: StopWords | undefined;
  quietHeadline: string;
  isShown: boolean;
  isAhead: boolean;
  onSectionMount: (element: HTMLElement | null) => void;
}

const getStopDesign = (
  stop: number,
  example: LandingExample,
  story: LandingStory | undefined,
): Design =>
  (stop === 2 ? story?.replicas?.design : stop === 3 ? story?.capacity?.design : undefined) ??
  example.design;

const toShare = (value: number) => Math.min(1, Math.max(0, value));
const mix = (from: number, to: number, share: number) => from + (to - from) * share;

const toGridImage = (minorShare: number) => {
  const minor = Math.round(GRID_ALPHA.minor * minorShare);
  const buildLine = (colour: string, alpha: number, angle: string) =>
    `linear-gradient(${angle}, color-mix(in srgb, var(${colour}) ${alpha.toString()}%, transparent) 1px, transparent 1px)`;
  return [
    buildLine("--canvas-grid-major", GRID_ALPHA.major, "180deg"),
    buildLine("--canvas-grid-major", GRID_ALPHA.major, "90deg"),
    buildLine("--canvas-grid-minor", minor, "180deg"),
    buildLine("--canvas-grid-minor", minor, "90deg"),
  ].join(",");
};

/** With no script, the grid stands still at the board's resting size. */
const STILL_GRID_STYLE = {
  backgroundImage: toGridImage(1),
  backgroundSize: `${(GRID_STEP * GRID_MAJOR_EVERY * 0.5).toString()}px ${(GRID_STEP * GRID_MAJOR_EVERY * 0.5).toString()}px`,
};

/** On the way out the board stands at full light, then goes dark. */
const toWayOutOpacity = (elapsed: number) =>
  1 - toEased((elapsed - END_DARK_FROM) / (1 - END_DARK_FROM));

/** Any other move lights the board again, from wherever it was. */
const toLitOpacity = (fromOpacity: number, elapsed: number) =>
  mix(fromOpacity, 1, toEased(elapsed / BOARD_RETURN_SHARE));

/**
 * The move that takes the board over from the opening: a move under way goes on from the
 * opening's last light and traffic, and the hero at rest mixes from them to its own again.
 */
const buildHandBackMove = (move: Move, handed: HandedBack, now: number): Move => {
  const fromLight = handed.light ?? move.fromLight;
  const fromTraffic = handed.trafficFactor ?? move.fromTraffic;
  const isUnderWay = now < move.startedAt + move.durationMs;
  if (isUnderWay || move.stop !== 0) return { ...move, fromLight, fromTraffic };
  return {
    ...move,
    startedAt: now,
    durationMs: HAND_BACK_MS,
    fromCamera: move.toCamera,
    fromLight,
    fromTraffic,
    fromBoardOpacity: 1,
    fromBarOffset: move.toBarOffset,
    isHandBack: true,
  };
};

const findSubjects = (
  example: LandingExample,
  story: LandingStory | undefined,
): StopSubjects | undefined => {
  const broken = story?.base.firstBreak;
  if (!broken) return undefined;
  return findStopSubjects(example.design, broken.nodeId, story.capacity?.firstBreak?.nodeId);
};

/** The lowest point a route of the example reaches, so a frame of the whole board keeps its loops. */
const findLowestRoutePoint = (design: Design): number =>
  Math.min(
    0,
    ...Object.values(design.routes ?? {}).flatMap((route) =>
      (route.waypoints ?? []).map((point) => point.y - 24),
    ),
  );

/**
 * The page below the hero: one flick is one stop, and the board flies to each by itself. With
 * reduced motion the camera cuts, and with no script the stops read as a normal page.
 */
export function LandingScroll({ example, hero, ending }: LandingScrollProps) {
  const story = useLandingStory();
  const words = useMemo(() => (story ? buildStopWords(story) : undefined), [story]);
  const subjects = useMemo(() => findSubjects(example, story), [example, story]);
  const drawnBottomPosition = useMemo(() => findLowestRoutePoint(example.design), [example.design]);

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const fadeRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const shadeRefs = useRef<(HTMLDivElement | null)[]>([null, null]);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);
  const controlsRef = useRef<StageControls | undefined>(undefined);
  const latest = useRef({ story, subjects });
  useEffect(() => {
    latest.current = { story, subjects };
  }, [story, subjects]);

  const [isBoardMounted, setBoardMounted] = useState(false);
  const [boardShare] = useState(createBoardShare);
  const [target, setTarget] = useState(0);
  const [shown, setShown] = useState(0);
  /** Undefined until the script runs, so a page with no script shows every stop's text. */
  const [mode, setMode] = useState<"on" | "still" | undefined>(undefined);

  const readFrameInput = useCallback((): FrameInput | undefined => {
    const stage = stageRef.current;
    const heroBlock = heroRef.current;
    if (!stage || !heroBlock) return undefined;
    const current = latest.current;
    const noSubjects: StopSubjects = { run: new Set(), close: new Set(), fix: new Set() };
    return {
      design: example.design,
      drawnBottomPosition,
      subjects: current.subjects ?? noSubjects,
      screen: { width: stage.clientWidth, height: stage.clientHeight },
      heroBottomPosition: heroBlock.offsetTop + heroBlock.offsetHeight,
    };
  }, [example.design, drawnBottomPosition]);

  const cameraFor = useCallback(
    (stop: number, input: FrameInput) =>
      buildStopCamera(latest.current.subjects || stop === 0 ? stop : END_STOP_INDEX, input),
    [],
  );
  const lightFor = useCallback(
    (stop: number, input: FrameInput) => {
      const subject = latest.current.subjects ? toStopSubject(stop, input.subjects) : undefined;
      return buildStopLight(example.design, subject);
    },
    [example.design],
  );

  const director = useRef({
    move: undefined as Move | undefined,
    layers: [
      { stop: -1, opacity: 0, startOpacity: 0 },
      { stop: -1, opacity: 0, startOpacity: 0 },
    ] as ShadeLayer[],
    front: 0,
    camera: undefined as Camera | undefined,
    light: undefined as BoardLight | undefined,
    traffic: CALM_TRAFFIC,
    boardOpacity: 1,
    barOffset: 0,
    isBack: false,
    ground: "",
    size: "",
    subjects: undefined as StopSubjects | undefined,
    shown: 0,
    /** The move whose last frame is drawn, so a board at rest is not drawn again. */
    settledMove: undefined as Move | undefined,
    handedBack: undefined as HandedBack | undefined,
    rise: undefined as { startedAt: number | undefined } | undefined,
  });

  const buildCamera = useCallback(
    (host: HTMLElement): Camera => {
      const input = readFrameInput();
      const state = director.current;
      if (state.camera) return state.camera;
      const fallback = { focusX: 0, focusY: 0, zoom: 0.5 };
      return input
        ? cameraFor(0, { ...input, screen: { width: host.clientWidth, height: host.clientHeight } })
        : fallback;
    },
    [cameraFor, readFrameInput],
  );

  const handleReady = useCallback(
    (controls: StageControls) => {
      controlsRef.current = controls;
      boardShare.setBoard(controls);
      if (!boardShare.isFilmTelling()) controls.startFlow();
    },
    [boardShare],
  );

  const readFilmControls = useCallback((): OpeningControls | undefined => {
    if (!controlsRef.current) return undefined;
    const readGeometry = () => {
      const stage = stageRef.current;
      const input = readFrameInput();
      const camera = director.current.camera ?? (input ? cameraFor(0, input) : undefined);
      if (!stage || !camera) return { entryNodeId: example.entryNodeId, cards: {}, edges: [] };
      const rect = stage.getBoundingClientRect();
      return getDrawnPlaces(example.design, example.entryNodeId, camera, {
        origin: { x: rect.left, y: rect.top },
        screen: { width: stage.clientWidth, height: stage.clientHeight },
      });
    };
    return {
      ...boardShare.film,
      readGeometry,
      releaseBoard: () => {
        director.current.handedBack = boardShare.takeFromFilm();
      },
    };
  }, [boardShare, cameraFor, example.design, example.entryNodeId, readFrameInput]);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const root = document.documentElement;
    const applyMotion = () => {
      setMode(motion.matches ? "still" : "on");
      root.style.scrollSnapType = motion.matches ? "" : "y mandatory";
    };
    applyMotion();
    motion.addEventListener("change", applyMotion);
    const showBoard = () => setBoardMounted(true);
    const cover = document.querySelector<HTMLElement>('[data-landing="opening"]');
    const isFilmWanted = root.dataset.opening === "1" && isOpeningWanted() && isOpeningOnTime();
    const film = { mountFrame: 0, stop: () => {} };
    if (cover && isFilmWanted) {
      boardShare.startFilm();
      film.stop = playOpeningFilm(cover, readFilmControls, showBoard);
    } else {
      delete root.dataset.opening;
      film.mountFrame = requestAnimationFrame(showBoard);
    }
    return () => {
      motion.removeEventListener("change", applyMotion);
      cancelAnimationFrame(film.mountFrame);
      film.stop();
      root.style.scrollSnapType = "";
    };
  }, [boardShare, readFilmControls]);

  useEffect(() => {
    const loop = { frame: 0 };
    const state = director.current;

    const readStop = () => {
      const middle = window.scrollY + window.innerHeight / 2;
      return sectionRefs.current.reduce(
        (stop, section, index) => (section && section.offsetTop <= middle ? index : stop),
        0,
      );
    };

    const startMove = ({
      stop,
      now,
      input,
      durationMs,
      cue,
    }: {
      stop: number;
      now: number;
      input: FrameInput;
      durationMs: number;
      cue: Cue;
    }) => {
      const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const fromCamera = state.camera ?? cameraFor(0, input);
      const fromLight = state.light ?? lightFor(0, input);
      state.move = {
        stop,
        startedAt: now,
        durationMs: isReduced ? 0 : durationMs,
        fromCamera,
        toCamera: cameraFor(stop, input),
        fromLight,
        toLight: lightFor(stop, input),
        fromTraffic: state.traffic,
        toTraffic: stop === 0 ? CALM_TRAFFIC : STORM_TRAFFIC,
        fromBoardOpacity: state.boardOpacity,
        fromBarOffset: state.barOffset,
        toBarOffset: stop === 0 ? toHeroBarOffset(input.heroBottomPosition) : 0,
        cue,
      };
      state.rise = undefined;
      const back = state.layers[state.front];
      const other = state.layers[1 - state.front];
      if (back && other) {
        if (other.opacity > 0.02) back.opacity = Math.max(back.opacity, other.opacity);
        back.startOpacity = back.opacity;
        state.front = 1 - state.front;
        state.layers[state.front] = { stop, opacity: 0, startOpacity: 0 };
      }
      controlsRef.current?.showDesign(getStopDesign(stop, example, latest.current.story));
      state.shown = -1;
      setShown(-1);
      setTarget(stop);
    };

    const setShadeStyles = (input: FrameInput) => {
      state.layers.forEach((layer, index) => {
        const element = shadeRefs.current[index];
        if (!element) return;
        const camera = state.move?.toCamera;
        const shade =
          latest.current.subjects && camera ? buildStopShade(layer.stop, input, camera) : undefined;
        const background = shade ? toShadeBackground(shade) : "none";
        if (element.dataset.background !== background) {
          element.dataset.background = background;
          element.style.background = background;
        }
        element.style.opacity = shade ? layer.opacity.toFixed(3) : "0";
      });
    };

    const setGroundStyles = (camera: Camera, input: FrameInput) => {
      const grid = gridRef.current;
      const endSection = sectionRefs.current[END_STOP_INDEX];
      if (!grid || !endSection) return;
      const height = input.screen.height;
      const scrolled = toShare((window.scrollY - (endSection.offsetTop - height)) / height);
      const boardGone = 1 - state.boardOpacity;
      const dark = boardGone * DARK_SHARE.boardGone + scrolled * DARK_SHARE.scroll;
      const projector = buildProjector(camera, input.screen);
      const scale = projector.getScaleAt({ x: camera.focusX, y: camera.focusY });
      const origin = projector.project({ x: 0, y: 0 });
      const minor = GRID_STEP * scale;
      const major = minor * GRID_MAJOR_EVERY;
      const minorShare = toShare(
        (minor - MINOR_SPACING_PX.hidden) / (MINOR_SPACING_PX.full - MINOR_SPACING_PX.hidden),
      );
      const majorSize = `${major.toFixed(2)}px ${major.toFixed(2)}px`;
      const minorSize = `${minor.toFixed(2)}px ${minor.toFixed(2)}px`;
      const position = `${(origin.x % major).toFixed(2)}px ${(origin.y % major).toFixed(2)}px`;
      const colour = `rgb(${mix(GROUND_FROM.red, GROUND_TO.red, dark).toFixed(1)} ${mix(GROUND_FROM.green, GROUND_TO.green, dark).toFixed(1)} ${mix(GROUND_FROM.blue, GROUND_TO.blue, dark).toFixed(1)})`;
      const opacity = (1 - boardGone * GRID_FADE.boardGone) * (1 - scrolled * GRID_FADE.scroll);
      const ground = `${majorSize}|${minorSize}|${position}|${colour}|${opacity.toFixed(3)}|${minorShare.toFixed(1)}`;
      if (ground === state.ground) return;
      state.ground = ground;
      grid.style.backgroundImage = toGridImage(Number(minorShare.toFixed(1)));
      grid.style.backgroundSize = [majorSize, majorSize, minorSize, minorSize].join(",");
      grid.style.backgroundPosition = Array(4).fill(position).join(",");
      grid.style.opacity = opacity.toFixed(3);
      grid.dataset.cell = major.toFixed(2);
      grid.dataset.lineX = (origin.x % major).toFixed(2);
      grid.dataset.lineY = (origin.y % major).toFixed(2);
      grid.dataset.minorShare = minorShare.toFixed(1);
      document.documentElement.style.setProperty("--landing-ground", colour);
    };

    const handleFrame = (now: number) => {
      loop.frame = requestAnimationFrame(handleFrame);
      const input = readFrameInput();
      if (!input) return;
      const size = `${input.screen.width.toString()}x${input.screen.height.toString()}`;
      const stop = readStop();
      const isNewStory = state.subjects !== latest.current.subjects;
      if (!state.move || stop !== state.move.stop) {
        const isBack = state.move !== undefined && stop < state.move.stop;
        const durationMs = isBack ? BACK_MS : (MOVE_MS[stop] ?? 1000);
        const cue = isBack ? CUE : stop === 3 ? LATE_CUE : stop === END_STOP_INDEX ? END_CUE : CUE;
        state.isBack = isBack;
        startMove({ stop, now, input, durationMs, cue });
      } else if (size !== state.size || isNewStory) {
        // A resize or the story's answer moves the frame, not the stop: land on it again at once.
        state.move = {
          ...state.move,
          toCamera: cameraFor(stop, input),
          toLight: lightFor(stop, input),
          fromCamera: cameraFor(stop, input),
          fromLight: lightFor(stop, input),
          durationMs: isNewStory ? state.move.durationMs : 0,
        };
        if (isNewStory)
          controlsRef.current?.showDesign(getStopDesign(stop, example, latest.current.story));
      }
      state.size = size;
      state.subjects = latest.current.subjects;
      const handed = state.handedBack;
      if (handed && state.move) {
        state.handedBack = undefined;
        state.move = buildHandBackMove(state.move, handed, now);
        state.settledMove = undefined;
        state.rise = { startedAt: undefined };
        controlsRef.current?.startFlow();
      }

      const move = state.move;
      if (!move) return;
      const elapsed = move.durationMs === 0 ? 1 : (now - move.startedAt) / move.durationMs;
      const share = toEased(elapsed);
      const isWayOut = move.stop === END_STOP_INDEX && !state.isBack;
      const cameraShare = isWayOut ? toEased(elapsed / END_PULL_SHARE) : share;
      const pulled = mixCamera(move.fromCamera, move.toCamera, cameraShare);
      const drift = isWayOut
        ? 1 - END_DRIFT_RATIO * toShare((elapsed - END_PULL_SHARE) / (1 - END_PULL_SHARE))
        : 1;
      const camera = { ...pulled, zoom: pulled.zoom * drift };
      state.boardOpacity = isWayOut
        ? toWayOutOpacity(toShare(elapsed))
        : toLitOpacity(move.fromBoardOpacity, toShare(elapsed));
      state.barOffset = mix(move.fromBarOffset, move.toBarOffset, share);
      const light = mixLight(move.fromLight, move.toLight, share);
      const rawTraffic = move.fromTraffic + (move.toTraffic - move.fromTraffic) * share;
      const traffic = Math.round(rawTraffic / TRAFFIC_STEP) * TRAFFIC_STEP;
      state.camera = camera;
      state.light = light;
      state.traffic = traffic;
      const controls = controlsRef.current;
      const isMoving = elapsed < 1 || state.settledMove !== move;
      if (controls && isMoving) {
        const isLightFull =
          (move.stop === 0 || move.stop === END_STOP_INDEX) && !(move.isHandBack && elapsed < 1);
        controls.setCamera(camera);
        boardShare.scroll.setLight(isLightFull ? undefined : light);
        boardShare.scroll.setTraffic(elapsed < 1 ? traffic : move.toTraffic);
        if (elapsed >= 1) state.settledMove = move;
      }
      const rise = state.rise;
      const isRising = rise !== undefined && move.stop === 0 && elapsed >= 1;
      if (rise && isRising) {
        const startedAt = rise.startedAt ?? now;
        rise.startedAt = startedAt;
        const progress = Math.min(1, (now - startedAt) / RISE.ms);
        const risen = RISE.from + (RISE.to - RISE.from) * Math.sin(Math.PI * progress);
        state.traffic = Math.round(risen / TRAFFIC_STEP) * TRAFFIC_STEP;
        boardShare.scroll.setTraffic(state.traffic);
        if (progress >= 1) state.rise = undefined;
      }

      const front = state.layers[state.front];
      const back = state.layers[1 - state.front];
      if (back)
        back.opacity =
          back.startOpacity * (1 - toEased((elapsed - move.cue.shadeOut) / SHADE_FADE));
      if (front) front.opacity = toEased((elapsed - move.cue.shadeIn) / SHADE_FADE);
      setShadeStyles(input);

      if (state.shown !== move.stop && elapsed >= move.cue.text) {
        state.shown = move.stop;
        setShown(move.stop);
      }
      const board = boardRef.current;
      if (board) board.style.opacity = state.boardOpacity.toFixed(3);
      setGroundStyles(camera, input);
      const fade = fadeRef.current;
      if (fade) fade.style.opacity = DEMO_STOPS.some((each) => each === move.stop) ? "1" : "0";
      const header = document.querySelector<HTMLElement>('[data-landing="header"]');
      if (header) header.style.opacity = window.scrollY > input.screen.height * 0.4 ? "1" : "0";
      const bar = stageRef.current?.querySelector<HTMLElement>('[data-landing="bar"]');
      if (bar) {
        bar.style.opacity = move.stop === END_STOP_INDEX ? "0" : "1";
        bar.style.transform = `translateY(${state.barOffset.toFixed(1)}px)`;
      }
    };

    const stopRise = () => {
      state.rise = undefined;
    };
    const touchEvents = ["pointerdown", "wheel", "keydown", "touchstart"] as const;
    touchEvents.forEach((name) => window.addEventListener(name, stopRise, { passive: true }));
    loop.frame = requestAnimationFrame(handleFrame);
    return () => {
      cancelAnimationFrame(loop.frame);
      touchEvents.forEach((name) => window.removeEventListener(name, stopRise));
    };
  }, [boardShare, cameraFor, example, lightFor, readFrameInput]);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const gesture = { last: 0, until: 0, sum: 0, isTail: false, targetTop: 0 };
    const readStop = () => {
      const middle = window.scrollY + window.innerHeight / 2;
      return sectionRefs.current.reduce(
        (stop, section, index) => (section && section.offsetTop <= middle ? index : stop),
        0,
      );
    };
    // One flick is one stop: the first wheel events of a flick move, and the rest of it is spent.
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || motion.matches) return;
      const stop = readStop();
      const delta = event.deltaMode === 1 ? event.deltaY * LINE_PX : event.deltaY;
      const isPastEnd = stop === END_STOP_INDEX && delta > 0;
      if (isPastEnd) return;
      event.preventDefault();
      // The event's own time, so a long frame inside a flick does not read as a pause.
      const now = event.timeStamp;
      const quietMs = now - gesture.last;
      gesture.last = now;
      const isSettling = Math.abs(window.scrollY - gesture.targetTop) > SETTLED_PX;
      const isLocked = now < gesture.until || (isSettling && now < gesture.until + SETTLE_MS);
      if (isLocked) return;
      if (gesture.isTail && quietMs < FLICK_GAP_MS) return;
      gesture.isTail = false;
      gesture.sum += delta;
      if (Math.abs(gesture.sum) < FLICK_PX) return;
      const next = Math.min(END_STOP_INDEX, Math.max(0, stop + Math.sign(gesture.sum)));
      gesture.sum = 0;
      gesture.isTail = true;
      gesture.until = now + FLICK_LOCK_MS;
      const section = sectionRefs.current[next];
      if (!section) return;
      gesture.targetTop = section.offsetTop;
      window.scrollTo({ top: section.offsetTop, behavior: "smooth" });
    };
    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, []);

  const handleStopChoice = (stop: number) => {
    const section = sectionRefs.current[stop];
    if (!section) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth";
    window.scrollTo({ top: section.offsetTop, behavior });
  };

  const stopNames = STOP_NAMES.map((name, index) => words?.[index - 1]?.headline ?? name);
  const points = story?.base.points ?? [];
  const shownPoints = target === 3 ? (story?.capacity?.points ?? points) : points;

  return (
    <div ref={rootRef} data-story={mode} className="group/story relative">
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-[var(--landing-ground,var(--canvas-field))]"
      >
        <div
          ref={gridRef}
          data-landing="grid"
          style={STILL_GRID_STYLE}
          className="absolute inset-0"
        />
      </div>
      <div ref={stageRef} aria-hidden className="sticky top-0 h-svh overflow-hidden">
        <div data-landing="light-slot" className="pointer-events-none absolute inset-0" />
        <div ref={boardRef} className="absolute inset-0">
          {isBoardMounted && (
            <LandingStage
              example={example}
              buildCamera={buildCamera}
              onReady={handleReady}
              points={shownPoints}
            />
          )}
        </div>
        {[0, 1].map((index) => (
          <div
            key={index}
            ref={(element) => {
              shadeRefs.current[index] = element;
            }}
            className="pointer-events-none absolute inset-0 opacity-0"
          />
        ))}
        <div
          ref={fadeRef}
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500"
        >
          <div className="absolute inset-x-0 top-0 h-[200px] bg-linear-to-b from-[var(--landing-ground,var(--canvas-field))] to-transparent" />
          <div className="absolute inset-x-0 bottom-0 hidden h-[190px] bg-linear-to-t min-[760px]:block from-[var(--landing-ground,var(--canvas-field))] to-transparent" />
        </div>
      </div>

      <div className="relative -mt-[100svh]">
        <section
          ref={(element) => {
            sectionRefs.current[0] = element;
          }}
          aria-label="What breaks first?"
          className="min-h-svh snap-start snap-always"
        >
          <div ref={heroRef}>{hero}</div>
        </section>

        {DEMO_STOPS.map((stop) => (
          <StopSection
            key={stop}
            stop={stop}
            words={words?.[stop - 1]}
            quietHeadline={QUIET_HEADLINES[stop - 1] ?? ""}
            isShown={shown === stop}
            isAhead={stop >= target}
            onSectionMount={(element) => {
              sectionRefs.current[stop] = element;
            }}
          />
        ))}

        <section
          ref={(element) => {
            sectionRefs.current[END_STOP_INDEX] = element;
          }}
          aria-label="What breaks first in yours?"
          className="flex min-h-svh snap-start snap-always flex-col"
        >
          <div
            data-shown={shown === END_STOP_INDEX}
            className={cn(
              "flex flex-1 flex-col transition-[opacity,translate] duration-500 group-data-[story=on]/story:data-[shown=false]:opacity-0",
              END_STOP_INDEX >= target
                ? "group-data-[story=on]/story:data-[shown=false]:translate-y-[18px]"
                : "",
            )}
          >
            {ending}
          </div>
        </section>
      </div>

      {mode && (
        <nav
          aria-label="Page sections"
          className="fixed top-1/2 right-[max(10px,1.4vw)] z-30 hidden -translate-y-1/2 flex-col sm:flex"
        >
          {stopNames.map((name, index) => (
            <button
              key={STOP_NAMES[index]}
              type="button"
              aria-label={name}
              aria-current={target === index ? "step" : undefined}
              onClick={() => handleStopChoice(index)}
              className="group/dot grid h-[30px] w-9 cursor-pointer place-items-center rounded focus-visible:outline-2 focus-visible:outline-ring"
            >
              <i
                className={cn(
                  "block w-[7px] rounded-full transition-[height,background-color] duration-300",
                  target === index
                    ? "h-6 bg-foreground"
                    : "h-[7px] bg-muted-foreground group-hover/dot:bg-foreground",
                )}
              />
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

/** One stop of the demo: a real heading, its sentences and its figure, beside the board. */
function StopSection({
  stop,
  words,
  quietHeadline,
  isShown,
  isAhead,
  onSectionMount,
}: StopSectionProps) {
  const isRight = TEXT_SIDE[stop] === "right";
  const headline = words?.headline ?? quietHeadline;

  return (
    <section
      ref={onSectionMount}
      aria-label={headline}
      style={HERO_TOP_STYLE}
      className="flex min-h-svh snap-start snap-always items-start pb-8 min-[760px]:items-center min-[760px]:pt-0!"
    >
      <div className="mx-auto flex w-[min(1280px,calc(100%-32px))] min-[760px]:w-[min(1280px,calc(100%-96px))]">
        <div
          data-shown={isShown}
          className={cn(
            "w-full transition-[opacity,translate] duration-500 data-[shown=false]:duration-300 min-[760px]:w-[min(336px,28%)] [@media(min-width:1500px)_and_(min-height:820px)]:w-[404px]",
            "group-data-[story=on]/story:data-[shown=false]:opacity-0",
            isAhead
              ? "group-data-[story=on]/story:data-[shown=false]:translate-y-[18px]"
              : "group-data-[story=on]/story:data-[shown=false]:-translate-y-[18px]",
            isRight && "min-[760px]:ml-auto",
          )}
        >
          <h2 className="text-3xl leading-none font-semibold tracking-tight text-balance min-[760px]:text-5xl [@media(min-width:1500px)_and_(min-height:820px)]:text-6xl">
            {headline}
          </h2>
          {words && (
            <>
              <p className="mt-3 text-lg leading-snug text-muted-foreground min-[760px]:text-xl">
                {words.sentences.map((sentence) => (
                  <span key={sentence} className="block">
                    {sentence}
                  </span>
                ))}
              </p>
              <p className="mt-9">
                <span
                  className={cn(
                    "block text-3xl leading-none font-semibold tracking-tight tabular-nums min-[760px]:text-5xl [@media(min-width:1500px)_and_(min-height:820px)]:text-6xl",
                    words.isBad ? "text-destructive" : "text-primary",
                  )}
                >
                  {words.figure}
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  {words.figureCaption}
                </span>
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
