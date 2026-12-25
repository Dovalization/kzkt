import { clamp, getNoise, OPENING, TENSION } from "./opening-numbers";

/** One small arc of lightning: where it starts, which way, how long, how thick and how bright. */
interface Arc {
  x: number;
  y: number;
  angle: number;
  length: number;
  seed: number;
  width: number;
  alpha: number;
}

/** The light that cannot get out of the K: a swelling glow, small arcs, bits drawn in. */
export const drawTension = (
  context: CanvasRenderingContext2D,
  time: number,
  foot: { x: number; y: number },
  head: { x: number; y: number },
  onFlash: () => void,
): number => {
  const leaveAt = OPENING.leave.at;
  const build =
    TENSION.seconds > 0.03 ? clamp((time - OPENING.tension) / (leaveAt - OPENING.tension)) : 0;
  const charge = time < leaveAt ? build ** 1.9 * TENSION.strength : 0;
  const tick = Math.floor(time * 38);
  const flicker = 0.8 + 0.2 * getNoise(tick * 1.7);
  const drawGlow = (radius: number, alpha: number) => {
    const gradient = context.createRadialGradient(foot.x, foot.y, 0, foot.x, foot.y, radius);
    gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
    gradient.addColorStop(0.16, `rgba(200,236,255,${0.8 * alpha})`);
    gradient.addColorStop(0.42, `rgba(122,209,255,${0.32 * alpha})`);
    gradient.addColorStop(1, "rgba(122,209,255,0)");
    context.fillStyle = gradient;
    context.fillRect(foot.x - radius, foot.y - radius, 2 * radius, 2 * radius);
  };
  const drawArc = ({ x, y, angle, length, seed, width, alpha }: Arc) => {
    context.beginPath();
    context.moveTo(x, y);
    [1, 2, 3, 4, 5].forEach((i) => {
      const share = i / 5;
      const offset = (getNoise(seed + i * 7.3) - 0.5) * length * 0.42 * (1 - share * 0.35);
      context.lineTo(
        x + Math.cos(angle) * length * share - Math.sin(angle) * offset,
        y + Math.sin(angle) * length * share + Math.cos(angle) * offset,
      );
    });
    context.lineJoin = "miter";
    context.strokeStyle = `rgba(122,209,255,${0.5 * alpha})`;
    context.lineWidth = width * 3.2;
    context.stroke();
    context.strokeStyle = `rgba(240,250,255,${alpha})`;
    context.lineWidth = width;
    context.stroke();
  };
  context.globalCompositeOperation = "lighter";
  if (charge > 0.01) {
    drawGlow(
      (9 + 40 * charge) * (0.94 + 0.12 * getNoise(tick)),
      Math.min(1, 0.25 + 0.9 * charge) * flicker,
    );
    const wanted = (1 + 3.2 * charge) * TENSION.arcs;
    const arcs = Math.floor(wanted) + (getNoise(tick * 2.3) < wanted % 1 ? 1 : 0);
    Array.from({ length: arcs }, (_, i) => i).forEach((i) => {
      const seed = tick * 13 + i * 97;
      if (getNoise(seed) < 0.25) return;
      const angle = Math.PI * (0.55 + 0.95 * getNoise(seed + 3));
      drawArc({
        ...foot,
        angle,
        length: (7 + 24 * charge) * (0.5 + 0.8 * getNoise(seed + 5)) * (0.4 + 0.6 * TENSION.arcs),
        seed,
        width: (0.5 + 0.5 * charge) * (0.6 + 0.4 * TENSION.arcs),
        alpha: Math.min(1, 0.35 + 0.7 * charge) * (0.45 + 0.55 * TENSION.arcs),
      });
    });
    Array.from({ length: 12 }, (_, i) => i).forEach((i) => {
      const phase = (getNoise(i * 5.1) + (time - OPENING.tension) * (1.3 + 1.6 * build)) % 1;
      const angle = getNoise(i * 9.7) * Math.PI * 2;
      const radius = (16 + 34 * getNoise(i * 3.3)) * (1 - phase);
      const alpha = Math.sin(phase * Math.PI) * charge * 0.9;
      if (alpha < 0.03) return;
      const reach = radius + 5 + 4 * charge;
      context.strokeStyle = `rgba(190,232,255,${alpha})`;
      context.lineWidth = 0.8;
      context.beginPath();
      context.moveTo(foot.x + Math.cos(angle) * radius, foot.y + Math.sin(angle) * radius);
      context.lineTo(foot.x + Math.cos(angle) * reach, foot.y + Math.sin(angle) * reach);
      context.stroke();
    });
  }
  const after = time - leaveAt;
  const isFlashing = after >= 0 && after < 0.3 && TENSION.strength > 0;
  if (isFlashing) {
    const fade = 1 - after / 0.3;
    drawGlow(26 + 46 * fade, fade * fade * 0.95 * Math.min(1.2, TENSION.strength));
    onFlash();
  }
  const flight = after / 0.5;
  const isFlying = flight > 0 && flight < 0.75 && TENSION.strength > 0;
  if (isFlying) {
    const fade = (1 - flight / 0.75) * TENSION.strength;
    const isAcross = flight < 0.45;
    [0, 1].forEach((i) => {
      const seed = tick * 17 + i * 53;
      if (getNoise(seed) < 0.35) return;
      const back = isAcross ? 0 : -Math.PI / 2;
      drawArc({
        x: head.x + (isAcross ? 6 : 0),
        y: head.y - (isAcross ? 0 : 6),
        angle: back + (getNoise(seed + 1) - 0.5) * 2.1,
        length: (10 + 20 * fade) * (0.5 + getNoise(seed + 2)),
        seed,
        width: 0.6,
        alpha: 0.75 * Math.min(1, fade + 0.15),
      });
    });
  }
  context.globalCompositeOperation = "source-over";
  return charge;
};
