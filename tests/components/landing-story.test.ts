import { formatErrorRate } from "kzkt/simulation/figure-format";
import { solve } from "kzkt/simulation/solver";
import { readLadder } from "kzkt/simulation/traffic-sweep";
import { describe, expect, it } from "vitest";

import { components, registryVersion } from "@/components/canvas/registry";
import { buildLandingExample } from "@/components/landing/landing-example";
import { buildLandingStory, STORY_SETTINGS } from "@/components/landing/landing-story";
import { buildStopWords, QUIET_HEADLINES } from "@/components/landing/landing-story-words";
import { formatFactor } from "@/shared/lib/format";

import type { Design } from "kzkt/design/design";

const { design, workload } = buildLandingExample();
const input = { design, workload, registryVersion, components };

const solveAtStoryTraffic = (solved: Design) =>
  solve(
    { design: solved, workload, registryVersion, trafficFactor: STORY_SETTINGS.trafficFactor },
    { components },
  );

describe("the landing story", () => {
  const story = buildLandingStory(input);
  const words = buildStopWords(story);

  it("reads where the example breaks first from the ladder", () => {
    const first = readLadder({ design, workload, registryVersion }, components).points[0];
    expect(story.base.firstBreak?.nodeId).toBe(first?.nodeId);
    expect(story.base.firstBreak?.trafficFactor).toBe(first?.atTrafficFactor);
  });

  it("takes each failure share from a solve at the story's traffic", () => {
    expect(story.base.errorRate).toBe(solveAtStoryTraffic(design).system.errorRate);
    const variants = [story.replicas, story.capacity].filter((variant) => variant !== undefined);
    expect(variants).toHaveLength(2);
    variants.forEach((variant) => {
      expect(variant.errorRate).toBe(solveAtStoryTraffic(variant.design).system.errorRate);
    });
  });

  it("changes only the node that breaks first", () => {
    const brokenId = story.base.firstBreak?.nodeId;
    const replicated = story.replicas?.design.nodes.find((node) => node.id === brokenId);
    expect(replicated?.replicas).toBe(STORY_SETTINGS.replicas);
    const widened = story.capacity?.design.nodes.find((node) => node.id === brokenId);
    const capacity = widened?.params?.replicaCapacityRps;
    const declared = components
      .get(widened?.componentId ?? "")
      ?.params.find((param) => param.key === "replicaCapacityRps");
    const original = declared?.kind === "number" ? declared.default : Number.NaN;
    expect(capacity).toBe(original * STORY_SETTINGS.capacityRatio);
    const untouched = (variant: Design | undefined) =>
      variant?.nodes.filter((node) => node.id !== brokenId);
    const others = design.nodes.filter((node) => node.id !== brokenId);
    expect(untouched(story.replicas?.design)).toEqual(others);
    expect(untouched(story.capacity?.design)).toEqual(others);
  });

  it("writes every figure of the stops from the solves", () => {
    const [breaks, replicas, capacity] = words;
    const first = story.base.firstBreak;
    expect(breaks?.headline).toContain(first?.label ?? "no label");
    expect(breaks?.sentences.join(" ")).toContain(formatFactor(first?.trafficFactor ?? 0));
    expect(breaks?.figure).toBe(formatErrorRate(story.base.errorRate));
    expect(replicas?.figure).toBe(formatErrorRate(story.replicas?.errorRate ?? 0));
    expect(capacity?.figure).toBe(formatErrorRate(story.capacity?.errorRate ?? 0));
    const next = story.capacity?.firstBreak;
    if (next) {
      expect(capacity?.sentences.join(" ")).toContain(formatFactor(next.trafficFactor));
      expect(capacity?.sentences.join(" ")).toContain(next.label);
    }
  });

  it("follows the solver when a figure moves", () => {
    const brokenId = story.base.firstBreak?.nodeId ?? "";
    const stronger = {
      ...input,
      design: {
        ...design,
        nodes: design.nodes.map((node) =>
          node.id === brokenId
            ? { ...node, params: { ...node.params, replicaCapacityRps: 1e6 } }
            : node,
        ),
      },
    };
    const moved = buildStopWords(buildLandingStory(stronger));
    expect(moved[0]?.headline).not.toBe(words[0]?.headline);
  });

  it("has quiet words with no figure for the page before the solves", () => {
    QUIET_HEADLINES.forEach((headline) => expect(headline).not.toMatch(/\d/));
  });
});
