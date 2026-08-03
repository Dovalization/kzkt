import { Text } from "pixi.js";

import { ERROR_FLOOR, formatErrorRate, formatLatency, formatUtilisation } from "@/engine/format";
import { bodySlotAnchor, nameAnchor, replicaAnchor } from "@/engine/node-geometry";
import { type Point, type Projector } from "@/engine/projection";

import { PALETTE } from "./palette";

import type { DrawableNode } from "./graph-layer";
import type { NodeState } from "@/engine/schema";
import type { Container } from "pixi.js";

/**
 * The text on a node face, pooled by node id.
 *
 * Split from `graph-layer` when the header band pushed that file past its line
 * budget, and the seam is the same one `type-glyphs` sits on: this is the module
 * that owns POOLED DISPLAY OBJECTS, where `graph-layer` owns shapes in a shared
 * context. Both exist because a `Text` or a parsed SVG rebuilt per frame costs a
 * font-atlas entry or an SVG parse sixty times a second, and both are therefore
 * created once, moved per frame, and destroyed with their node.
 */

/**
 * Two slots, and why not three.
 *
 * Three were tried and do not fit. The widest realistic set is `>999%`,
 * `12.3k queued` and `100% err` — about 219 screen pixels of text at 15px on a
 * face 168 world units wide, so the centre slot ran straight through the right
 * one. `another project` puts exactly two numbers on this row, and that
 * turns out not to be a stylistic choice but the width limit stated in a layout.
 *
 * So each corner holds one slot, and each slot holds the most important of
 * several competing facts.
 *
 * ── LEFT: how much ───────────────────────────────────────────
 *
 * Utilisation is NOT here unconditionally, which is what freed the room. Below
 * 100% the gauge already says it, to a precision nobody reads off two digits —
 * the text exists to say what the gauge CANNOT. Past 100% the gauge is pinned
 * full and can no longer distinguish 105% from 333%, which is the difference
 * between one more replica and four, so the number takes over.
 *
 * That leaves the slot free on a healthy node, and shed claims it: the gap
 * between offered and served had no representation anywhere on the board, and it
 * is the question the tool exists to answer.
 */
const howMuchFor = (drawable: DrawableNode): string => {
  const { state } = drawable;
  if (!state || state.status === "idle") return "";

  if (hasCeiling(drawable) && state.utilisation > 1) return formatUtilisation(state.utilisation);

  const shed = shedFractionOf(state);
  return shed >= ERROR_FLOOR ? `${formatErrorRate(shed)} shed` : "";
};

export const hasCeiling = (drawable: DrawableNode): boolean =>
  (drawable.component?.capacity.rpsPerReplica ?? 0) > 0;

/**
 * ── RIGHT: how it is behaving ────────────────────────────────
 *
 * Latency, unless the node is failing, in which case latency lies.
 *
 * `counterfactual.ts` records the mechanism: a hard-down dependency fails FAST,
 * so its caller's latency collapses to its own service time. Stopping the store
 * on the milestone chain takes the app server from ~80ms to 74.8ms while it
 * starts failing every request. A face reading `74.8ms` there is the board
 * agreeing with the wrong intuition — that quick and quiet means well — so past
 * the error floor this slot becomes the error rate instead. A slot showing the
 * wrong thing is worse than one showing nothing.
 */
const howBehavingFor = (state: NodeState): string =>
  isFailing(state) ? `${formatErrorRate(state.errorRate)} err` : formatLatency(state.latencyMs);

/**
 * What fraction of what arrived never got served.
 *
 * `offeredRps - servedRps` over offered. Admission control opens that gap —
 * `shedAbove` rejects past a threshold rather than queueing forever — and it was
 * computed on every solve and drawn nowhere, so a node dropping 40% of its
 * traffic showed an outline colour and no number at all.
 */
export const shedFractionOf = (state: NodeState): number =>
  state.offeredRps > 0 ? Math.max(0, state.offeredRps - state.servedRps) / state.offeredRps : 0;

/**
 * Worth saying out loud, which is a lower bar than `saturated` and a different
 * question from it. A node can be idle and failing, or full and fine.
 */
const isFailing = (state: NodeState): boolean => state.errorRate >= ERROR_FLOOR;

/**
 * The four pieces of text on a face, and why they are four.
 *
 * They were one `Text` with a newline in it, which is cheaper and was wrong for
 * the same reason the flat face was: a single style cannot say that the top line
 * is fixed and the bottom line moves. Split, each takes the weight its side of
 * the rule earns.
 *
 * The two body slots are separate for a different reason again — each has its OWN
 * ANCHOR, one hanging off each bottom corner. One `Text` could not do that, and
 * one centred string ran out of width at `79.7ms · 12 queued`, which overran the
 * port discs. Separate anchors also let either be absent without the other
 * shifting, which is what makes a healthy node quiet: one number, on the right.
 */
export interface NodeLabels {
  name: Text;
  replicas: Text;
  howMuch: Text;
  howBehaving: Text;
}

const FONT = "ui-sans-serif, system-ui";

const buildLabels = (): NodeLabels => {
  const body = (fill: number) =>
    new Text({ text: "", style: { fill, fontFamily: FONT, fontSize: 15 } });

  const labels: NodeLabels = {
    name: new Text({
      text: "",
      style: { fill: PALETTE.label, fontFamily: FONT, fontSize: 15, fontWeight: "600" },
    }),
    replicas: new Text({
      text: "",
      style: { fill: PALETTE.label, fontFamily: FONT, fontSize: 15 },
    }),
    // Bright, because it is the exception: on a healthy node this slot is empty,
    // so anything in it is worth reading.
    howMuch: body(PALETTE.label),
    howBehaving: body(PALETTE.labelDim),
  };

  labels.name.anchor.set(0, 0.5);
  labels.replicas.anchor.set(0.5, 0.5);
  labels.howMuch.anchor.set(0, 0.5);
  labels.howBehaving.anchor.set(1, 0.5);

  return labels;
};

/**
 * Labels, pooled by node id.
 *
 * A `Text` per frame would rebuild a font atlas entry on every pan. These are
 * created once, moved and rescaled per frame, and destroyed only when their node
 * leaves the scene.
 */
export const drawLabels = (
  container: Container,
  pool: Map<string, NodeLabels>,
  projector: Projector,
  drawables: DrawableNode[],
): void => {
  const live = new Set(drawables.map((drawable) => drawable.id));

  [...pool.entries()].forEach(([id, labels]) => {
    if (live.has(id)) return;
    Object.values(labels).forEach((text) => {
      container.removeChild(text);
      text.destroy();
    });
    pool.delete(id);
  });

  drawables.forEach((drawable) => {
    const existing = pool.get(drawable.id);
    const labels = existing ?? buildLabels();

    if (!existing) {
      Object.values(labels).forEach((text) => container.addChild(text));
      pool.set(drawable.id, labels);
    }

    const scale = Math.max(0.35, projector.scaleAt(drawable.position));

    const place = (text: Text, content: string, anchor: Point) => {
      if (text.text !== content) text.text = content;
      // Hidden rather than empty: an absent slot is the common case now, and a
      // zero-width `Text` still costs a draw call and a font-atlas lookup.
      text.visible = content !== "";
      const screen = projector.project(anchor);
      text.position.set(screen.x, screen.y);
      text.scale.set(scale);
    };

    const { position, state } = drawable;
    place(labels.name, drawable.component?.name ?? drawable.id, nameAnchor(position));
    place(labels.replicas, `×${drawable.replicas.toString()}`, replicaAnchor(position));
    place(labels.howMuch, howMuchFor(drawable), bodySlotAnchor(position, "left"));
    place(
      labels.howBehaving,
      state && state.status !== "idle" ? howBehavingFor(state) : "",
      bodySlotAnchor(position, "right"),
    );
  });
};
