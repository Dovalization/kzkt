import { Text } from "pixi.js";

import { formatErrorRate, formatLatency, formatUtilisation, isFailing } from "@/engine/format";
import { nameAnchor, readoutAnchor, replicaAnchor } from "@/engine/node-geometry";
import { type Point, type Projector } from "@/engine/projection";

import { PALETTE } from "./palette";

import type { DrawableNode } from "./graph-layer";
import type { Container } from "pixi.js";

/**
 * The text on a node face, pooled by node id.
 *
 * Split from `graph-layer` when the header band pushed that file past its line
 * budget, and the seam is the same one `type-glyphs` sits on: this is the
 * module that owns POOLED DISPLAY OBJECTS, where `graph-layer` owns shapes in a
 * shared context. Both exist because a `Text` or a parsed SVG rebuilt per frame
 * costs a font-atlas entry or an SVG parse sixty times a second, and both are
 * therefore created once, moved per frame, and destroyed with their node.
 */

/**
 * Utilisation and latency — the body, and the only text below the rule.
 *
 * Those two rather than offered rps, because they are what answer "is this the
 * problem?" — throughput alone is a big number with no opinion about whether it
 * is too big. The rps is one click away in the inspector, next to the
 * derivation that explains it. It also did not fit: the face is 168 world units
 * wide and a third number overflowed it at every zoom.
 *
 * A node with no throughput ceiling shows latency alone. Its utilisation is
 * always zero — there is nothing to be a fraction of — and `0%` beside a client
 * passing 8,000 rps reads as "doing nothing" rather than "not the kind of thing
 * that saturates".
 *
 * A node the solver has not reached returns EMPTY, and the body is left blank
 * under a header that is still complete. Padding it with `0% · 0.0ms` would
 * claim an answer where there is none, and an empty body under a filled header
 * says "not solved yet" in a way a bare name floating in a box never did.
 */
const readoutFor = (drawable: DrawableNode): string => {
  const { state } = drawable;
  if (!state || state.status === "idle") return "";

  const hasCeiling = (drawable.component?.capacity.rpsPerReplica ?? 0) > 0;

  /*
   * Past the floor the second number is the error rate, and latency gives up
   * its slot.
   *
   * Not because latency is less interesting then — because it is misleading.
   * `counterfactual.ts` records the mechanism: a hard-down dependency fails
   * FAST, so its caller's latency collapses to its own service time. Stopping
   * the store on the milestone chain takes the app server from ~80ms to 74.8ms
   * while it starts failing every request. A face reading `11% · 74.8ms` there
   * is the board agreeing with the wrong intuition — that quick and quiet means
   * well — and it was the only thing the face could say, because `status` is
   * driven by utilisation and in-flight work and neither of them moves.
   *
   * A third number was tried and does not fit: 168 world units holds
   * `11% · 74.8ms` and overflows at every zoom with one more.
   */
  const trailing = isFailing(state)
    ? `${formatErrorRate(state.errorRate)} err`
    : formatLatency(state.latencyMs);

  return hasCeiling ? `${formatUtilisation(state.utilisation)} · ${trailing}` : trailing;
};

/**
 * The three pieces of text on a face, and why they are three.
 *
 * They were one `Text` with a newline in it, which is cheaper and was wrong for
 * the same reason the flat face was: a single style cannot say that the top
 * line is fixed and the bottom line moves. Split, each takes the weight its
 * side of the rule earns — the name solid because it is the identity, the count
 * dim because it is subordinate to it, the readout largest because it is the
 * number the tool exists to show you.
 *
 * Each also gets its own anchor, which one block could not have: the header is
 * a left-aligned row with a right-aligned count at the far end, and the body is
 * centred under the bar.
 */
export interface NodeLabels {
  name: Text;
  replicas: Text;
  readout: Text;
}

const FONT = "ui-sans-serif, system-ui";

const buildLabels = (): NodeLabels => {
  const name = new Text({
    text: "",
    style: { fill: PALETTE.label, fontFamily: FONT, fontSize: 15, fontWeight: "600" },
  });
  const replicas = new Text({
    text: "",
    style: { fill: PALETTE.labelDim, fontFamily: FONT, fontSize: 14 },
  });
  const readout = new Text({
    text: "",
    style: { fill: PALETTE.label, fontFamily: FONT, fontSize: 16, align: "center" },
  });

  // Left, right and centre — the anchor is what makes each one sit where the
  // geometry says, since `*Anchor` returns the point the text hangs from rather
  // than a box to fit it in.
  name.anchor.set(0, 0.5);
  replicas.anchor.set(1, 0.5);
  readout.anchor.set(0.5, 0.5);

  return { name, replicas, readout };
};

/**
 * Labels, pooled by node id.
 *
 * A `Text` per frame would rebuild a font atlas entry on every pan. These are
 * created once, moved and rescaled per frame, and destroyed only when their
 * node leaves the scene.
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
      // Hidden rather than empty: an unsolved node has no body, and a zero-width
      // `Text` still costs a draw call and a font-atlas lookup per frame.
      text.visible = content !== "";
      const screen = projector.project(anchor);
      text.position.set(screen.x, screen.y);
      text.scale.set(scale);
    };

    const { position } = drawable;
    place(labels.name, drawable.component?.name ?? drawable.id, nameAnchor(position));
    place(labels.replicas, `×${drawable.replicas.toString()}`, replicaAnchor(position));
    place(labels.readout, readoutFor(drawable), readoutAnchor(position));
  });
};
