import { TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";

import { mixCamera, mixLight, STOP } from "./landing-frames";
import { STORY_STEP_RATIO } from "./landing-story";

import type { HandedBack } from "./opening-hand-over";
import type { BoardLight } from "@/board/light";
import type { Camera } from "@/board/projection";

/** How long the camera takes to reach each stop, in milliseconds; a move back is quicker. */
const MOVE_MS: Record<number, number> = {
  [STOP.hero]: 900,
  [STOP.run]: 1200,
  [STOP.close]: 950,
  [STOP.fix]: 1050,
  [STOP.end]: 1900,
};
const BACK_MS = 800;
/** The traffic at the hero; every stop of the demo is at the story's traffic, past the first break. */
const CALM_TRAFFIC_FACTOR = 1;
/** The traffic rises in the story's steps while the camera moves. */
const PAGE_TRAFFIC_STEP = STORY_STEP_RATIO * TRAFFIC_STEP;
/** After the opening, the traffic rises once by itself to the story's traffic, and comes back. */
const RISE_MS = 5000;
/** The board goes on from the opening's last light and traffic to the stop's in this long. */
const HAND_BACK_MS = 400;
/**
 * The way out, as shares of its move: the camera pulls back to the whole board at full light,
 * the board stands with a slow drift, then it goes dark, and only then the ending's text comes.
 */
const END_PULL_SHARE = 0.53;
const END_DARK_FROM_SHARE = 0.66;
const END_DRIFT_RATIO = 0.025;
/** A board coming back from the dark ending takes this share of its move to light up. */
const BOARD_RETURN_SHARE = 0.5;
const SHADE_FADE_SHARE = 0.42;

/** When, as a share of the camera's move, the old shadow goes, the new one comes, and the text comes. */
export interface Cue {
  shadeOutShare: number;
  shadeInShare: number;
  textShare: number;
}
const CUE: Cue = { shadeOutShare: 0, shadeInShare: 0.3, textShare: 0.54 };
/** The ending's text waits until its board is dark. */
const END_CUE: Cue = { shadeOutShare: 0, shadeInShare: 0.3, textShare: 1 };
/** The third stop starts its camera later, so its shadow and its text wait too. */
const LATE_CUE: Cue = { shadeOutShare: 0.28, shadeInShare: 0.5, textShare: 0.74 };

/** Where the board is when a move starts, and where the move takes it. */
export interface BoardPose {
  camera: Camera;
  light: BoardLight;
  trafficFactor: number;
  boardOpacityShare: number;
  barOffsetUnits: number;
  /** How far the logo has gone from the hero to the header, and how far the header's bar is in. */
  headerShare: number;
}

/** One flight of the camera to a stop, with everything that changes on the way. */
export interface Move {
  stopIndex: number;
  isBack: boolean;
  startedAtMs: number;
  durationMs: number;
  fromCamera: Camera;
  toCamera: Camera;
  fromLight: BoardLight;
  toLight: BoardLight;
  fromTrafficFactor: number;
  toTrafficFactor: number;
  fromBoardOpacityShare: number;
  fromBarOffsetUnits: number;
  toBarOffsetUnits: number;
  fromHeaderShare: number;
  toHeaderShare: number;
  cue: Cue;
}

/** Where a move lands: its stop's camera, light, traffic and bar. */
export type MoveTarget = Pick<
  Move,
  "toCamera" | "toLight" | "toTrafficFactor" | "toBarOffsetUnits" | "toHeaderShare"
>;

/** What the page draws at one moment of a move. */
export interface Frame {
  /** How far through the move, past 1 once it has landed. */
  elapsedShare: number;
  camera: Camera;
  light: BoardLight;
  /** The light the board is told: none at all where every card is lit, at the hero and the end. */
  toldLight: BoardLight | undefined;
  trafficFactor: number;
  boardOpacityShare: number;
  barOffsetUnits: number;
  headerShare: number;
  shadeInShare: number;
  /** The share of the old shadow that is left. */
  shadeLeftShare: number;
  isTextDue: boolean;
}

const toEased = (value: number) => {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped * clamped * (3 - 2 * clamped);
};
const toShare = (value: number) => Math.min(1, Math.max(0, value));
const mix = (from: number, to: number, share: number) => from + (to - from) * share;
const toTrafficStep = (factor: number) =>
  Math.round(factor / PAGE_TRAFFIC_STEP) * PAGE_TRAFFIC_STEP;

/**
 * A move to a stop. The first move of the page lands at once, so a reload or Back at any stop
 * shows that stop and not a flight to it, and so does every move with reduced motion.
 */
export const buildMove = ({
  stopIndex,
  fromStopIndex,
  nowMs,
  from,
  target,
  isReduced,
}: {
  stopIndex: number;
  fromStopIndex: number | undefined;
  nowMs: number;
  from: BoardPose;
  target: MoveTarget;
  isReduced: boolean;
}): Move => {
  const isBack = fromStopIndex !== undefined && stopIndex < fromStopIndex;
  const durationMs = isBack ? BACK_MS : (MOVE_MS[stopIndex] ?? MOVE_MS[STOP.run] ?? 0);
  const cue = isBack
    ? CUE
    : stopIndex === STOP.fix
      ? LATE_CUE
      : stopIndex === STOP.end
        ? END_CUE
        : CUE;
  return {
    stopIndex,
    isBack,
    startedAtMs: nowMs,
    durationMs: isReduced || fromStopIndex === undefined ? 0 : durationMs,
    fromCamera: from.camera,
    fromLight: from.light,
    fromTrafficFactor: from.trafficFactor,
    fromBoardOpacityShare: from.boardOpacityShare,
    fromBarOffsetUnits: from.barOffsetUnits,
    fromHeaderShare: from.headerShare,
    ...target,
    cue,
  };
};

/**
 * The same stop, framed again. A resize lands on the new frame at once; the story's answer
 * goes on from where the board is, so the camera does not cut.
 */
export const buildReframedMove = ({
  move,
  target,
  isNewStory,
  nowMs,
  from,
}: {
  move: Move;
  target: MoveTarget;
  isNewStory: boolean;
  nowMs: number;
  from: BoardPose;
}): Move =>
  isNewStory
    ? {
        ...move,
        ...target,
        startedAtMs: nowMs,
        fromCamera: from.camera,
        fromLight: from.light,
        fromTrafficFactor: from.trafficFactor,
        fromBarOffsetUnits: from.barOffsetUnits,
        fromHeaderShare: from.headerShare,
      }
    : {
        ...move,
        ...target,
        fromCamera: target.toCamera,
        fromLight: target.toLight,
        fromBarOffsetUnits: target.toBarOffsetUnits,
        fromHeaderShare: target.toHeaderShare,
        durationMs: 0,
      };

/**
 * The move that takes the board over from the opening: a move under way goes on from the
 * opening's last light and traffic, and the hero at rest mixes from them to its own again.
 */
export const buildHandBackMove = (move: Move, handed: HandedBack, nowMs: number): Move => {
  const fromLight = handed.light ?? move.fromLight;
  const fromTrafficFactor = handed.trafficFactor ?? move.fromTrafficFactor;
  const isUnderWay = nowMs < move.startedAtMs + move.durationMs;
  if (isUnderWay || move.stopIndex !== STOP.hero) return { ...move, fromLight, fromTrafficFactor };
  return {
    ...move,
    startedAtMs: nowMs,
    durationMs: HAND_BACK_MS,
    fromCamera: move.toCamera,
    fromLight,
    fromTrafficFactor,
    fromBoardOpacityShare: 1,
    fromBarOffsetUnits: move.toBarOffsetUnits,
    fromHeaderShare: move.toHeaderShare,
  };
};

/** Today's traffic at the hero; the story's traffic at every other stop, once the story is back. */
export const getStopTrafficFactor = (stopIndex: number, storyTrafficFactor: number | undefined) =>
  stopIndex === STOP.hero ? CALM_TRAFFIC_FACTOR : (storyTrafficFactor ?? CALM_TRAFFIC_FACTOR);

/** The board at rest at the hero, before the page has drawn a frame. */
export const buildRestingPose = (camera: Camera, light: BoardLight): BoardPose => ({
  camera,
  light,
  trafficFactor: CALM_TRAFFIC_FACTOR,
  boardOpacityShare: 1,
  barOffsetUnits: 0,
  headerShare: 0,
});

/** What the page draws at a moment of a move. The same move and moment always give the same frame. */
export const getFrame = (move: Move, nowMs: number): Frame => {
  const elapsedShare = move.durationMs === 0 ? 1 : (nowMs - move.startedAtMs) / move.durationMs;
  const eased = toEased(elapsedShare);
  const isWayOut = move.stopIndex === STOP.end && !move.isBack;
  const cameraShare = isWayOut ? toEased(elapsedShare / END_PULL_SHARE) : eased;
  const pulled = mixCamera(move.fromCamera, move.toCamera, cameraShare);
  const driftRatio = isWayOut
    ? 1 - END_DRIFT_RATIO * toShare((elapsedShare - END_PULL_SHARE) / (1 - END_PULL_SHARE))
    : 1;
  const boardOpacityShare = isWayOut
    ? 1 - toEased((elapsedShare - END_DARK_FROM_SHARE) / (1 - END_DARK_FROM_SHARE))
    : mix(move.fromBoardOpacityShare, 1, toEased(elapsedShare / BOARD_RETURN_SHARE));
  const light = mixLight(move.fromLight, move.toLight, eased);
  const hasLanded = elapsedShare >= 1;
  const isAllLit = move.stopIndex === STOP.hero || move.stopIndex === STOP.end;
  const trafficFactor = hasLanded
    ? move.toTrafficFactor
    : toTrafficStep(mix(move.fromTrafficFactor, move.toTrafficFactor, eased));

  return {
    elapsedShare,
    camera: { ...pulled, zoom: pulled.zoom * driftRatio },
    light,
    toldLight: isAllLit && hasLanded ? undefined : light,
    trafficFactor,
    boardOpacityShare,
    barOffsetUnits: mix(move.fromBarOffsetUnits, move.toBarOffsetUnits, eased),
    headerShare: mix(move.fromHeaderShare, move.toHeaderShare, eased),
    shadeInShare: toEased((elapsedShare - move.cue.shadeInShare) / SHADE_FADE_SHARE),
    shadeLeftShare: 1 - toEased((elapsedShare - move.cue.shadeOutShare) / SHADE_FADE_SHARE),
    isTextDue: elapsedShare >= move.cue.textShare,
  };
};

/** The traffic of the rise after the opening: up to the story's traffic and back, in half steps. */
export const getRiseTrafficFactor = (
  startedAtMs: number,
  nowMs: number,
  toTrafficFactor: number,
): { trafficFactor: number; isDone: boolean } => {
  const progressShare = Math.min(1, (nowMs - startedAtMs) / RISE_MS);
  const risen = mix(CALM_TRAFFIC_FACTOR, toTrafficFactor, Math.sin(Math.PI * progressShare));
  return { trafficFactor: toTrafficStep(risen), isDone: progressShare >= 1 };
};
