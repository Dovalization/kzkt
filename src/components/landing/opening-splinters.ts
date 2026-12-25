interface Splinter {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  width: number;
}

/** Where a spray of splinters starts, which way it is thrown, how many and how hard. */
interface SplinterSpray {
  x: number;
  y: number;
  vx: number;
  vy: number;
  count: number;
  speed: number;
}

/** The splinters thrown off where the light strikes, which fall, fade and are gone. */
export const createSplinters = (
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D | null,
) => {
  const splinters: Splinter[] = [];

  const addSpray = ({ x, y, vx, vy, count, speed }: SplinterSpray) => {
    const thrown = Array.from({ length: Math.max(0, count) }, () => {
      const angle = Math.random() * Math.PI * 2;
      const velocity = speed * (0.35 + Math.random());
      return {
        x,
        y,
        vx: vx * (0.15 + 0.25 * Math.random()) + Math.cos(angle) * velocity,
        vy: vy * (0.15 + 0.25 * Math.random()) + Math.sin(angle) * velocity - 22,
        age: 0,
        life: 0.16 + Math.random() * 0.3,
        width: 0.6 + Math.random() * 0.7,
      };
    });
    splinters.push(...thrown);
  };

  const advance = (step: number) => {
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    const [width, height] = [window.innerWidth, window.innerHeight];
    if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
    if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineCap = "round";
    splinters.forEach((splinter) => {
      splinter.age += step;
      splinter.vy += 300 * step;
      splinter.x += splinter.vx * step;
      splinter.y += splinter.vy * step;
      const left = 1 - splinter.age / splinter.life;
      if (left <= 0) return;
      context.strokeStyle =
        left > 0.55 ? `rgba(255,255,255,${0.95 * left})` : `rgba(122,209,255,${0.95 * left})`;
      context.lineWidth = splinter.width;
      context.beginPath();
      context.moveTo(splinter.x, splinter.y);
      context.lineTo(splinter.x - splinter.vx * 0.024, splinter.y - splinter.vy * 0.024);
      context.stroke();
    });
    const flying = splinters.filter((splinter) => splinter.age < splinter.life);
    splinters.splice(0, splinters.length, ...flying);
  };

  return { addSpray, advance, isEmpty: () => splinters.length === 0 };
};
