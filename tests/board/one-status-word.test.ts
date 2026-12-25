import { buildNodeRows } from "kzkt/cli/solve-report";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, REGISTRY_VERSION } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { STATUS_LABEL } from "kzkt/simulation/status-label";
import { findBreakingPoints, summariseRung } from "kzkt/simulation/traffic-sweep";
import { findUnsettledNodes } from "kzkt/simulation/unsettled-nodes";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { buildStatusBadges } from "@/board/node-badges";
import { buildBodyRows } from "@/board/node-figures";

const ROOT = join(__dirname, "../..");

const DESIGNS = [
  "designs-template/shop.design.yaml",
  "docs/case-study/black-friday-sale.design.yaml",
  "docs/evidence/testbeds/product-audit/checkout-queued.design.yaml",
  "docs/evidence/testbeds/product-audit/checkout-sync.design.yaml",
  "docs/evidence/testbeds/product-audit/filler.design.yaml",
  "docs/evidence/testbeds/product-audit/home-feed-fan-out-on-read.design.yaml",
  "kzkt/checkout.design.yaml",
  "tests/fixtures/cli/unsettled-loop.design.yaml",
  "tests/fixtures/complex/commerce.design.yaml",
  "tests/fixtures/complex/feed.design.yaml",
  "tests/fixtures/complex/telemetry.design.yaml",
  "tests/format/golden/checkout.fan-out.design.yaml",
  "tests/format/golden/collab.live-room.design.yaml",
  "tests/format/golden/feed.read-path.design.yaml",
  "tests/format/golden/ingest.write-path.design.yaml",
  "tests/format/golden/maximal.design.yaml",
  "tests/format/golden/region.split.design.yaml",
  "tests/format/golden/timeline.fan-out.design.yaml",
];

const TRAFFIC_FACTORS = [1, 4, 16];

const readDesign = (path: string) => {
  const { document } = parseDesignText(readFileSync(join(ROOT, path), "utf8"));
  const workload = toWorkload(document);
  if (workload === undefined) throw new Error(`${path} has no workload`);
  return { design: fromDesignDocument(document), workload };
};

describe.each(DESIGNS)("one word for a node's status, in %s", (path) => {
  const { design, workload } = readDesign(path);
  const rungs = TRAFFIC_FACTORS.map((trafficFactor) => ({
    trafficFactor,
    solution: solve(
      { design, workload, trafficFactor, registryVersion: REGISTRY_VERSION },
      { components: COMPONENT_REGISTRY },
    ),
  }));

  it.each(TRAFFIC_FACTORS)(
    "is the same on the card, the badge and the command line at %d×",
    (factor) => {
      const solution = rungs.find((rung) => rung.trafficFactor === factor)?.solution;
      if (solution === undefined) throw new Error(`no solve at ${factor}×`);
      const unsettledNodes = findUnsettledNodes(design.edges, solution.findings);
      const commandLine = buildNodeRows({ path, design, workload, solution }, COMPONENT_REGISTRY);

      for (const node of design.nodes) {
        const state = solution.nodes[node.id];
        if (state === undefined) continue;
        const word = STATUS_LABEL[state.status];
        const archetype = COMPONENT_REGISTRY.get(node.componentId)?.archetype;
        const unsettled = unsettledNodes.get(node.id);

        const cardWords = buildBodyRows(state, archetype, { unsettled })
          .filter((row) => row.status !== undefined)
          .map((row) => row.label);
        const badgeWords = buildStatusBadges(state)
          .filter((badge) => badge.status !== undefined)
          .map((badge) => badge.label);
        const isQuiet = state.status === "healthy" || state.status === "idle";

        expect(cardWords, node.id).toEqual(isQuiet ? [] : [word.toLowerCase()]);
        expect(badgeWords, node.id).toEqual(state.status === "healthy" ? [] : [word.toLowerCase()]);
        expect(commandLine.find((row) => row.id === node.id)?.status, node.id).toBe(word);
      }
    },
  );

  it("pins a node with the word it has at that traffic, and never for failing alone", () => {
    const pins = findBreakingPoints(
      rungs.map(({ trafficFactor, solution }) => ({
        trafficFactor,
        solution: summariseRung(solution),
      })),
    );

    for (const pin of pins) {
      const solution = rungs.find((rung) => rung.trafficFactor === pin.atTrafficFactor)?.solution;
      expect(pin.status).toBe(solution?.nodes[pin.nodeId]?.status);
      expect(pin.status).not.toBe("failing");
    }
  });
});
