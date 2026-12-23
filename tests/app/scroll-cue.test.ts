import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const readSource = (relativePath: string): string =>
  readFileSync(path.join(import.meta.dirname, "..", "..", relativePath), "utf8");

const globalsCss = readSource("src/app/globals.css");
const canvasSource = readSource("src/components/canvas/canvas.tsx");
const bottomPanelSource = readSource("src/components/canvas/bottom-panel.tsx");
const sidebarSource = readSource("src/components/ui/sidebar.tsx");

const FADE_SELECTOR = ".scroll-cue::after";

const readRule = (selector: string): string => {
  const start = globalsCss.indexOf(`${selector} {`);
  expect(start, `${selector} is not declared in globals.css`).toBeGreaterThan(-1);
  return globalsCss.slice(start, globalsCss.indexOf("}", start));
};

describe("the cue at the foot of a scroll region", () => {
  it("is put on the inspector's scroll region and on the bottom panel's, and on nothing else", () => {
    expect(canvasSource).toMatch(/<SidebarContent[^>]*className="scroll-cue /);
    expect(canvasSource.match(/className="scroll-cue /g)).toHaveLength(1);
    expect(bottomPanelSource).toMatch(/cn\(\s*"scroll-cue min-h-0 overflow-y-auto"/);
    expect(bottomPanelSource.match(/"scroll-cue /g)).toHaveLength(1);
  });

  it("draws the chevron in the colour of --muted-foreground", () => {
    const mutedForeground = /--muted-foreground:\s*(#[0-9a-f]{6});/i.exec(globalsCss)?.[1];
    expect(mutedForeground, "--muted-foreground is not a hex colour in globals.css").toBeDefined();
    const encodedColour = (mutedForeground ?? "").replace("#", "%23");

    expect(readRule(FADE_SELECTOR)).toContain(`stroke='${encodedColour}'`);
  });

  it("is declared only where scroll timelines exist, so that nothing else changes without them", () => {
    const supportsBlock = globalsCss.slice(
      globalsCss.indexOf("@supports (animation-timeline: scroll())"),
    );

    expect(supportsBlock.startsWith("@supports (animation-timeline: scroll())")).toBe(true);
    expect(supportsBlock.indexOf(FADE_SELECTOR)).toBeGreaterThan(-1);
    expect(supportsBlock.indexOf(FADE_SELECTOR)).toBeLessThan(supportsBlock.indexOf("@keyframes"));
  });

  it("is painted in the panel's own colour, the token that the sidebar's inner card paints", () => {
    expect(readRule(FADE_SELECTOR)).toContain("var(--scroll-cue-surface, var(--card))");
    expect(canvasSource).toContain("[--scroll-cue-surface:var(--sidebar)]");
    expect(sidebarSource).toContain('data-slot="sidebar-inner"');
    expect(sidebarSource).toMatch(/data-slot="sidebar-inner"\s+className="[^"]*\bbg-sidebar\b/);
  });

  it("holds a chevron, so that a faded line is not read as a cut one", () => {
    expect(readRule(FADE_SELECTOR)).toContain("data:image/svg+xml");
    expect(readRule(FADE_SELECTOR)).toContain("m6 9 6 6 6-6");
  });

  it("sits the chevron on a disc of the panel's colour, so that it covers no text", () => {
    const rule = readRule(FADE_SELECTOR);
    const discStart = rule.indexOf("radial-gradient(");

    expect(discStart).toBeGreaterThan(rule.indexOf("m6 9 6 6 6-6"));
    expect(discStart).toBeLessThan(rule.indexOf("linear-gradient("));
    expect(rule.slice(discStart)).toMatch(
      /^radial-gradient\(\s*circle 10px[^;]*var\(--scroll-cue-surface, var\(--card\)\) 9px/,
    );
  });

  it("is a block 24 pixels tall, takes no room, lets clicks through and starts clear", () => {
    const rule = readRule(FADE_SELECTOR);

    expect(rule).toContain("display: block");
    expect(rule).toContain("height: 24px");
    expect(rule).toContain("margin-top: -24px");
    expect(rule).toContain("pointer-events: none");
    expect(rule).toContain("position: sticky");
    expect(rule).toContain("opacity: 0");
  });

  it("fades out over the last 24 pixels of scrolling", () => {
    const rule = readRule(FADE_SELECTOR);

    expect(rule).toContain("animation-timeline: scroll(nearest block)");
    expect(rule).toContain("animation-range: calc(100% - 24px) 100%");
  });
});
