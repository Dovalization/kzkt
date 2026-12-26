import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { components, registryVersion } from "@/components/canvas/registry";
import { buildLandingExample } from "@/components/landing/landing-example";
import {
  BAD_SHARE,
  buildLandingStory,
  getRailEnd,
  type LandingStory,
  type StoryBreak,
  type StoryVariant,
} from "@/components/landing/landing-story";
import { buildStopWords, describeFailingShare } from "@/components/landing/landing-story-words";
import { formatFactor } from "@/shared/lib/format";

import type { Design } from "kzkt/design/design";

const { design, workload } = buildLandingExample();
const input = { design, workload, registryVersion, components };

const getErrorRateAt = (solved: Design, trafficFactor: number) =>
  solve({ design: solved, workload, registryVersion, trafficFactor }, { components }).system
    .errorRate;

const withCapacity = (nodeId: string, replicaCapacityRps: number): Design => ({
  ...design,
  nodes: design.nodes.map((node) =>
    node.id === nodeId ? { ...node, params: { ...node.params, replicaCapacityRps } } : node,
  ),
});

describe("the landing story of the example as it is", () => {
  const story = buildLandingStory(input);
  const broken = story.base.firstBreak;
  const words = buildStopWords(story);

  it("is told at a traffic past the first break, where a bad share of requests fails", () => {
    expect(broken).toBeDefined();
    expect(story.trafficFactor).toBeGreaterThan(broken?.trafficFactor ?? Infinity);
    expect(story.base.errorRate).toBeGreaterThanOrEqual(BAD_SHARE);
    expect(getRailEnd(story)).toBeGreaterThanOrEqual(story.trafficFactor);
  });

  it("shows each stop's figure as a solve of its design at the story's traffic", () => {
    const designs = [design, story.replicas?.design, story.capacity?.design];
    words.forEach((stop, index) => {
      const shown = designs[index];
      expect(shown).toBeDefined();
      expect(stop.figure).toBe(
        describeFailingShare(getErrorRateAt(shown ?? design, story.trafficFactor)).figure,
      );
    });
  });

  it("doubles the replicas, then the capacity, of the node that breaks first and of no other", () => {
    const brokenId = broken?.nodeId;
    const before = design.nodes.find((node) => node.id === brokenId);
    const replicated = story.replicas?.design.nodes.find((node) => node.id === brokenId);
    expect(replicated?.replicas).toBe((before?.replicas ?? 1) * 2);
    expect(story.replicaCount).toBe(replicated?.replicas);
    const others = design.nodes.filter((node) => node.id !== brokenId);
    const untouched = (variant: StoryVariant | undefined) =>
      variant?.design.nodes.filter((node) => node.id !== brokenId);
    expect(untouched(story.replicas)).toEqual(others);
    expect(untouched(story.capacity)).toEqual(others);
  });

  it("gives a store's reason only for a store", () => {
    const saysWrites = words.some((stop) => stop.sentences.join(" ").includes("write"));
    expect(saysWrites).toBe(
      broken?.archetype === "datastore" && words[1]?.headline === "More replicas won't help",
    );
  });
});

describe("the landing story when the solver's figures move", () => {
  it("moves its traffic past a break that moves past today's story traffic", () => {
    const today = buildLandingStory(input);
    const brokenId = today.base.firstBreak?.nodeId ?? "";
    const capacity = components
      .get(design.nodes.find((node) => node.id === brokenId)?.componentId ?? "")
      ?.params.find((param) => param.key === "replicaCapacityRps");
    const declared = capacity?.kind === "number" ? capacity.default : Number.NaN;
    const moved = buildLandingStory({ ...input, design: withCapacity(brokenId, declared * 1.6) });
    const movedBreak = moved.base.firstBreak;

    expect(movedBreak).toBeDefined();
    expect(moved.trafficFactor).toBeGreaterThan(movedBreak?.trafficFactor ?? Infinity);
    expect(moved.trafficFactor).not.toBe(today.trafficFactor);
    const movedWords = buildStopWords(moved);
    movedWords.forEach((stop) =>
      expect(stop.figureCaption).not.toContain(formatFactor(today.trafficFactor)),
    );
    expect(moved.base.errorRate).toBeGreaterThanOrEqual(BAD_SHARE);
  });
});

const BREAK: StoryBreak = {
  nodeId: "orders",
  label: "Orders",
  archetype: "service",
  trafficFactor: 4.25,
  status: "saturated",
};

const buildVariant = (errorRate: number, firstBreak: StoryBreak | undefined): StoryVariant => ({
  design,
  firstBreak,
  points: [],
  errorRate,
});

const buildStory = (changes: Partial<LandingStory> = {}): LandingStory => ({
  trafficFactor: 5,
  base: buildVariant(0.2, BREAK),
  replicas: buildVariant(0.18, BREAK),
  replicaCount: 4,
  capacity: buildVariant(0.001, {
    ...BREAK,
    nodeId: "records",
    label: "Records",
    trafficFactor: 9,
  }),
  ...changes,
});

describe("the words of each stop", () => {
  it("names the part that breaks first, the traffic where it does, and the traffic of the figure", () => {
    const [first] = buildStopWords(buildStory({ trafficFactor: 6.5 }));

    expect(first?.headline).toBe("Orders breaks first");
    expect(first?.sentences).toEqual(["At 4.25× today's traffic, it is full."]);
    expect(first?.figure).toBe("About 1 in 5");
    expect(first?.figureCaption).toBe("requests fail at 6.5×");
  });

  it("gives no store's reason when more replicas of another part do not help", () => {
    const [, replicas] = buildStopWords(buildStory());

    expect(replicas?.headline).toBe("More replicas won't help");
    expect(replicas?.sentences).toEqual(["Its failures fall by less than half."]);
    expect(replicas?.figureCaption).toBe("still fail with four replicas");
  });

  it("gives a store's reason when more replicas of a store do not help", () => {
    const store = { ...BREAK, archetype: "datastore" as const };
    const [, replicas] = buildStopWords(
      buildStory({ base: buildVariant(0.2, store), replicas: buildVariant(0.18, store) }),
    );

    expect(replicas?.sentences).toEqual([
      "Every replica has to do every write.",
      "Another one fills up just as fast.",
    ]);
  });

  it("says more replicas help, with their count, when they cut the failures by more than half", () => {
    const [, replicas] = buildStopWords(
      buildStory({ replicas: buildVariant(0.02, BREAK), replicaCount: 6 }),
    );

    expect(replicas?.headline).toBe("More replicas help");
    expect(replicas?.sentences).toEqual(["Six replicas share the load."]);
    expect(replicas?.figureCaption).toBe("fail with six replicas");
  });

  it("says where twice the capacity holds to, and what gives way next", () => {
    const next = (nodeId: string, label: string) =>
      buildVariant(0.001, { ...BREAK, nodeId, label, trafficFactor: 9 });

    const [, , other] = buildStopWords(buildStory({ capacity: next("records", "Records") }));
    const [, , again] = buildStopWords(buildStory({ capacity: next("orders", "Orders") }));
    const [, , none] = buildStopWords(buildStory({ capacity: buildVariant(0, undefined) }));
    const [, , short] = buildStopWords(buildStory({ capacity: buildVariant(0.15, BREAK) }));

    expect(other?.headline).toBe("Twice the capacity will");
    expect(other?.sentences).toEqual(["It holds up to 9×.", "Then Records is next."]);
    expect(again?.sentences).toEqual(["It holds up to 9×.", "Then Orders gives way again."]);
    expect(none?.sentences).toEqual(["It holds to the end of the scale."]);
    expect(short?.headline).toBe("Twice the capacity is not enough");
  });

  it("says nothing breaks when nothing does, with the figure at the end of the scale", () => {
    const stops = buildStopWords(
      buildStory({
        trafficFactor: 16,
        base: buildVariant(0, undefined),
        replicas: undefined,
        replicaCount: undefined,
        capacity: undefined,
      }),
    );

    expect(stops).toEqual([
      {
        headline: "Nothing breaks",
        sentences: ["Up to the end of the scale, every part copes."],
        figure: "0.0%",
        figureCaption: "of requests fail at 16×",
        isBad: false,
      },
    ]);
  });

  it("judges no fix where requests do not fail at the story's traffic", () => {
    const stops = buildStopWords(buildStory({ base: buildVariant(0.001, BREAK) }));

    expect(stops.map((stop) => stop.headline)).toEqual(["Orders breaks first"]);
  });
});

describe("the share of requests that fail, as the page says it", () => {
  it.each([
    [0.201, "About 1 in 5", true],
    [0.5, "About 1 in 2", true],
    [0.34, "About 1 in 3", true],
    [0.098, "About 1 in 10", true],
    [0.02, "About 1 in 50", true],
    [0.3, "About 30%", false],
    [0.27, "About 30%", false],
    [0.14, "About 14%", false],
    [0.73, "About 70%", false],
    [0.95, "About 95%", false],
  ])("says %f as %s, past the break", (errorRate, figure, isOneIn) => {
    expect(describeFailingShare(errorRate)).toEqual({ figure, isOneIn });
  });

  it("keeps a share exact where the design copes, and where every request fails", () => {
    expect(describeFailingShare(0.001)).toEqual({ figure: "0.1%", isOneIn: false });
    expect(describeFailingShare(1)).toEqual({ figure: "100%", isOneIn: false });
  });

  it("says every stop's share the same way, and its caption to match", () => {
    const [first, replicas, capacity] = buildStopWords(buildStory());

    expect(first).toMatchObject({ figure: "About 1 in 5", figureCaption: "requests fail at 5×" });
    expect(replicas?.figure).toBe("About 18%");
    expect(capacity).toMatchObject({ figure: "0.1%", figureCaption: "of requests fail at 5×" });
  });
});
