"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";

import { GRID_MAJOR_EVERY, GRID_STEP, MINOR_SPACING_PX } from "@/board/grid";
import { buildProjector } from "@/board/projection";
import { cn } from "@/shared/utils/cn";

import { LandingBoardBoundary } from "./landing-board-boundary";
import {
  type BoardPose,
  buildHandBackMove,
  buildMove,
  buildReframedMove,
  buildRestingPose,
  getFrame,
  getRiseTrafficFactor,
  getStopTrafficFactor,
  type Move,
  type MoveTarget,
} from "./landing-director";
import { QUIET_FLICK, readFlick } from "./landing-flick";
import {
  buildStopCamera,
  buildStopLight,
  buildStopShade,
  DEMO_STOPS,
  findStopSubjects,
  type FrameInput,
  getDrawnPlaces,
  GROUND_GRID_PCT,
  HERO_TOP_STYLE,
  STOP,
  type StopSubjects,
  TEXT_SIDE,
  toHeroBarOffset,
  toShadeBackground,
  toStopSubject,
} from "./landing-frames";
import { getRailEnd, type LandingStory } from "./landing-story";
import { buildStopWords, QUIET_HEADLINES, type StopWords } from "./landing-story-words";
import { isOpeningOnTime, isOpeningWanted } from "./opening-decision";
import { type OpeningControls, playOpeningFilm } from "./opening-film";
import { createBoardShare, type HandedBack } from "./opening-hand-over";
import { useLandingStory } from "./use-landing-story";

import type { LandingExample } from "./landing-example";
import type { StageControls } from "./landing-stage";
import type { Camera } from "@/board/projection";
import type { Design } from "kzkt/design/design";

const LandingStage = dynamic(
  () => import("./landing-stage").then((module) => module.LandingStage),
  {
    ssr: false,
  },
);

/** A wheel that counts in lines moves this far for each; a scroll this near its stop has reached it. */
const LINE_PX = 16;
const SETTLED_PX = 2;
/** The ground darkens to its end, and the grid fades with it; the ending's dark is the larger part. */
const GROUND_FROM = { red: 12, green: 14, blue: 26 };
const GROUND_TO = { red: 3, green: 4, blue: 9 };
const DARK_SHARE = { boardGone: 0.3, scroll: 0.7 };
const GRID_FADE = { boardGone: 0.5, scroll: 0.72 };

const STOP_NAMES = [
  "What breaks first?",
  ...QUIET_HEADLINES,
  "What breaks first in yours?",
] as const;

interface ShadeLayer {
  stop: number;
  opacity: number;
  startOpacity: number;
}

interface DirectorState {
  move: Move | undefined;
  layers: ShadeLayer[];
  front: number;
  /** Where the board stands at the last frame; undefined until the first. */
  pose: BoardPose | undefined;
  /** The board is at no light at all, at the ending, and its flow stands still. */
  isDark: boolean;
  ground: string;
  size: string;
  subjects: StopSubjects | undefined;
  shown: number;
  /** The move whose last frame is drawn, so a board at rest is not drawn again. */
  settledMove: Move | undefined;
  handedBack: HandedBack | undefined;
  rise: { startedAt: number | undefined } | undefined;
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
  (stop === STOP.close
    ? story?.replicas?.design
    : stop === STOP.fix
      ? story?.capacity?.design
      : undefined) ?? example.design;

/** The stop whose section holds the middle of the screen. */
const getStopAtMiddle = (sections: readonly (HTMLElement | null)[]) => {
  const middle = window.scrollY + window.innerHeight / 2;
  return sections.reduce(
    (stop, section, index) => (section && section.offsetTop <= middle ? index : stop),
    0,
  );
};

const toShare = (value: number) => Math.min(1, Math.max(0, value));
const mix = (from: number, to: number, share: number) => from + (to - from) * share;

const toGridImage = (minorShare: number) => {
  const minor = Math.round(GROUND_GRID_PCT.minor * minorShare);
  const buildLine = (colour: string, alpha: number, angle: string) =>
    `linear-gradient(${angle}, color-mix(in srgb, var(${colour}) ${alpha.toString()}%, transparent) 1px, transparent 1px)`;
  return [
    buildLine("--canvas-grid-major", GROUND_GRID_PCT.major, "180deg"),
    buildLine("--canvas-grid-major", GROUND_GRID_PCT.major, "90deg"),
    buildLine("--canvas-grid-minor", minor, "180deg"),
    buildLine("--canvas-grid-minor", minor, "90deg"),
  ].join(",");
};

/** With no script, the grid stands still at the board's resting size. */
const STILL_GRID_STYLE = {
  backgroundImage: toGridImage(1),
  backgroundSize: `${(GRID_STEP * GRID_MAJOR_EVERY * 0.5).toString()}px ${(GRID_STEP * GRID_MAJOR_EVERY * 0.5).toString()}px`,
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
      buildStopCamera(latest.current.subjects || stop === STOP.hero ? stop : STOP.end, input),
    [],
  );
  const lightFor = useCallback(
    (stop: number, input: FrameInput) => {
      const subject = latest.current.subjects ? toStopSubject(stop, input.subjects) : undefined;
      return buildStopLight(example.design, subject);
    },
    [example.design],
  );

  const director = useRef<DirectorState>({
    move: undefined,
    layers: [
      { stop: -1, opacity: 0, startOpacity: 0 },
      { stop: -1, opacity: 0, startOpacity: 0 },
    ],
    front: 0,
    pose: undefined,
    isDark: false,
    ground: "",
    size: "",
    subjects: undefined,
    shown: 0,
    settledMove: undefined,
    handedBack: undefined,
    rise: undefined,
  });

  const buildCamera = useCallback(
    (host: HTMLElement): Camera => {
      const input = readFrameInput();
      const state = director.current;
      if (state.pose) return state.pose.camera;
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
      const stop = director.current.move?.stopIndex;
      if (stop !== undefined)
        controls.showDesign(getStopDesign(stop, example, latest.current.story));
      if (!boardShare.isFilmTelling()) controls.startFlow();
    },
    [boardShare, example],
  );

  const readFilmControls = useCallback((): OpeningControls | undefined => {
    if (!controlsRef.current) return undefined;
    const readGeometry = () => {
      const stage = stageRef.current;
      const input = readFrameInput();
      const camera =
        director.current.pose?.camera ?? (input ? cameraFor(STOP.hero, input) : undefined);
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

    const readPose = (input: FrameInput): BoardPose =>
      state.pose ?? buildRestingPose(cameraFor(STOP.hero, input), lightFor(STOP.hero, input));
    const buildTarget = (stop: number, input: FrameInput): MoveTarget => ({
      toCamera: cameraFor(stop, input),
      toLight: lightFor(stop, input),
      toTrafficFactor: getStopTrafficFactor(stop, latest.current.story?.trafficFactor),
      toBarOffsetUnits: stop === STOP.hero ? toHeroBarOffset(input.heroBottomPosition) : 0,
      toHeaderShare: stop === STOP.hero ? 0 : 1,
    });

    const startMove = (stop: number, now: number, input: FrameInput) => {
      state.move = buildMove({
        stopIndex: stop,
        fromStopIndex: state.move?.stopIndex,
        nowMs: now,
        from: readPose(input),
        target: buildTarget(stop, input),
        isReduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      });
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

    const setGroundStyles = (camera: Camera, boardOpacityShare: number, input: FrameInput) => {
      const grid = gridRef.current;
      const endSection = sectionRefs.current[STOP.end];
      if (!grid || !endSection) return;
      const height = input.screen.height;
      const scrolled = toShare((window.scrollY - (endSection.offsetTop - height)) / height);
      const boardGone = 1 - boardOpacityShare;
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

    /**
     * The logo rests in the hero's flow, and travels between where the hero stands at the top of
     * the page and the header. It holds at the hero while the page scrolls away from it, because
     * the camera's move, which it goes with, starts only when the next stop takes the middle.
     */
    const setHeaderStyles = (share: number) => {
      const header = document.querySelector<HTMLElement>('[data-landing="header"]');
      const ground = header?.querySelector<HTMLElement>('[data-landing="header-ground"]');
      const start = header?.querySelector<HTMLElement>('[data-landing="header-start"]');
      const mark = header?.querySelector<HTMLElement>('[data-landing="header-logo"]');
      const logo = document.querySelector<HTMLElement>('[data-landing="logo"]');
      const slot = logo?.parentElement;
      const opacity = share.toFixed(3);
      if (ground) ground.style.opacity = opacity;
      if (start) {
        start.style.opacity = opacity;
        start.style.visibility = share > 0 ? "visible" : "hidden";
      }
      const isLogoMissing = !logo || !slot || !mark;
      if (isLogoMissing) return;
      const isAtRest = share <= 0 && window.scrollY < 1;
      if (isAtRest) {
        logo.style.removeProperty("position");
        logo.style.removeProperty("transform");
        return;
      }
      const to = mark.getBoundingClientRect();
      const slotRect = slot.getBoundingClientRect();
      const from = {
        left: slotRect.left,
        top: slotRect.top + window.scrollY,
        width: slotRect.width,
      };
      const width = mix(from.width, to.width, share);
      logo.style.position = "fixed";
      logo.style.transform = `translate(${mix(from.left, to.left, share).toFixed(2)}px, ${mix(from.top, to.top, share).toFixed(2)}px) scale(${(width / slot.offsetWidth).toFixed(4)})`;
    };

    const handleFrame = (now: number) => {
      loop.frame = requestAnimationFrame(handleFrame);
      const input = readFrameInput();
      if (!input) return;
      const size = `${input.screen.width.toString()}x${input.screen.height.toString()}x${input.heroBottomPosition.toString()}`;
      const stop = getStopAtMiddle(sectionRefs.current);
      const isNewStory = state.subjects !== latest.current.subjects;
      if (!state.move || stop !== state.move.stopIndex) {
        startMove(stop, now, input);
      } else if (size !== state.size || isNewStory) {
        state.move = buildReframedMove({
          move: state.move,
          target: buildTarget(stop, input),
          isNewStory,
          nowMs: now,
          from: readPose(input),
        });
        state.settledMove = undefined;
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
      const frame = getFrame(move, now);
      const hasLanded = frame.elapsedShare >= 1;
      const pose: BoardPose = {
        camera: frame.camera,
        light: frame.light,
        trafficFactor: frame.trafficFactor,
        boardOpacityShare: frame.boardOpacityShare,
        barOffsetUnits: frame.barOffsetUnits,
        headerShare: frame.headerShare,
      };
      state.pose = pose;
      const controls = controlsRef.current;
      const isMoving = !hasLanded || state.settledMove !== move;
      if (controls && isMoving) {
        controls.setCamera(frame.camera);
        boardShare.scroll.setLight(frame.toldLight);
        boardShare.scroll.setTraffic(frame.trafficFactor);
        if (hasLanded) state.settledMove = move;
      }
      const rise = state.rise;
      const riseTo = latest.current.story?.trafficFactor;
      const isRising =
        rise !== undefined && riseTo !== undefined && move.stopIndex === STOP.hero && hasLanded;
      if (rise && isRising) {
        const startedAt = rise.startedAt ?? now;
        rise.startedAt = startedAt;
        const risen = getRiseTrafficFactor(startedAt, now, riseTo);
        pose.trafficFactor = risen.trafficFactor;
        boardShare.scroll.setTraffic(risen.trafficFactor);
        if (risen.isDone) state.rise = undefined;
      }

      const front = state.layers[state.front];
      const back = state.layers[1 - state.front];
      if (back) back.opacity = back.startOpacity * frame.shadeLeftShare;
      if (front) front.opacity = frame.shadeInShare;
      setShadeStyles(input);

      if (state.shown !== move.stopIndex && frame.isTextDue) {
        state.shown = move.stopIndex;
        setShown(move.stopIndex);
      }
      const board = boardRef.current;
      if (board) board.style.opacity = pose.boardOpacityShare.toFixed(3);
      const isDark = pose.boardOpacityShare === 0;
      if (controls && isDark !== state.isDark) {
        state.isDark = isDark;
        if (isDark) controls.stopFlow();
        else if (!boardShare.isFilmTelling()) controls.startFlow();
      }
      setGroundStyles(frame.camera, pose.boardOpacityShare, input);
      const fade = fadeRef.current;
      if (fade) fade.style.opacity = DEMO_STOPS.some((each) => each === move.stopIndex) ? "1" : "0";
      setHeaderStyles(frame.headerShare);
      const bar = stageRef.current?.querySelector<HTMLElement>('[data-landing="bar"]');
      if (bar) {
        bar.style.opacity = controls && move.stopIndex !== STOP.end ? "1" : "0";
        bar.style.transform = `translateY(${pose.barOffsetUnits.toFixed(1)}px)`;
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
      document.documentElement.style.removeProperty("--landing-ground");
    };
  }, [boardShare, cameraFor, example, lightFor, readFrameInput]);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const gesture = { flick: QUIET_FLICK, targetTop: 0 };
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || motion.matches) return;
      const lineUnits = event.deltaMode === 1 ? LINE_PX : 1;
      const { state, answer } = readFlick(gesture.flick, {
        atMs: event.timeStamp,
        deltaUnits: event.deltaY * lineUnits,
        sidewaysUnits: event.deltaX * lineUnits,
        stopIndex: getStopAtMiddle(sectionRefs.current),
        lastStopIndex: STOP.end,
        isSettling: Math.abs(window.scrollY - gesture.targetTop) > SETTLED_PX,
      });
      gesture.flick = state;
      if (answer.kind === "pass") return;
      event.preventDefault();
      const section = answer.kind === "move" ? sectionRefs.current[answer.stopIndex] : undefined;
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
  const shownPoints = target === STOP.fix ? (story?.capacity?.points ?? points) : points;
  const railEnd = getRailEnd(story);

  return (
    <div data-story={mode} className="group/story relative">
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
            <LandingBoardBoundary>
              <LandingStage
                example={example}
                buildCamera={buildCamera}
                onReady={handleReady}
                points={shownPoints}
                railEnd={railEnd}
              />
            </LandingBoardBoundary>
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
            sectionRefs.current[STOP.end] = element;
          }}
          aria-label="What breaks first in yours?"
          className="flex min-h-svh snap-start snap-always flex-col"
        >
          <div
            data-shown={shown === STOP.end}
            className={cn(
              "flex flex-1 flex-col transition-[opacity,translate] duration-500 group-data-[story=on]/story:data-[shown=false]:opacity-0",
              STOP.end >= target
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
