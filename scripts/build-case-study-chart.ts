/**
 * Solves the Black Friday case study's design across the traffic range and
 * writes `docs/media/black-friday/checkout-failures-by-traffic.svg`.
 *
 * Run via: pnpm build:case-study-chart
 *
 * It also prints each step's figures. They are the rows of the article's table,
 * which is written by hand, so compare the two after a change to the design or
 * the engine.
 *
 * Vega renders with no DOM, so its SVG has no `<title>`, `<desc>` or colour
 * scheme. The marks are painted with CSS variables, and the style block that
 * defines them for light and dark is put in after rendering.
 */

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, REGISTRY_VERSION } from "kzkt/registry/loader";
import { solveWithRetryStorm } from "kzkt/simulation/solver";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, View } from "vega";
import { compile } from "vega-lite";

import type { Design } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";
import type { TopLevelSpec } from "vega-lite";

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const designPath = join(repositoryRoot, "docs/case-study/black-friday-sale.design.yaml");
const chartPath = join(repositoryRoot, "docs/media/black-friday/checkout-failures-by-traffic.svg");

const SHOPPERS_LABEL = "Shoppers";
const PAYMENT_PROVIDER_LABEL = "Payment provider";
const CHECKOUT_REQUEST_CLASS_ID = "request-class-1";
const RAISED_RATE_LIMIT_RPS = 250;

const FIRST_TRAFFIC_FACTOR = 5;
const LAST_TRAFFIC_FACTOR = 10;
const TRAFFIC_STEP = 0.25;
/** The article's Black Friday multiple: the peak minute against the average minute. */
const PEAK_TRAFFIC_FACTOR = 8.27;
const RULE_OF_THUMB_FROM_TRAFFIC_FACTOR = 8.5;
const FAILING_SHARE_CAP = 0.4;
/** Where the cart store's label starts, as a share on the y-axis: above the orange line and below the blue one. */
const CART_STORE_LABEL_SHARE = 0.18;

const PLOT_WIDTH = 281;
const PLOT_HEIGHT = 181;
/** A series has left its baseline once it is this far above its figure at the first step. */
const RISE_ABOVE_BASELINE = 0.002;

const SERIES = {
  checkoutDefaultLimit: "Checkout, default limit",
  checkoutLimitRaised: "Checkout, limit raised",
  allRequests: "All requests",
} as const;

type SeriesName = (typeof SERIES)[keyof typeof SERIES];

interface FailingShareRow {
  trafficFactor: number;
  series: SeriesName;
  failingShare: number;
}

const STYLE = `<style>
svg{--surface:#ffffff;--ink:#191919;--ink-2:#666666;--grid:#e6e6e6;--band:#f2f2f2;--s1:#257de0;--s2:#f47230;--s3:#00b894}
@media (prefers-color-scheme:dark){svg{--surface:#191919;--ink:#efefef;--ink-2:#9c9c9c;--grid:#333333;--band:#242424;--s1:#338ced;--s2:#e76624;--s3:#00a888}}
</style>`;

const FONT_FAMILY = `-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif`;

const findNodeId = (design: Design, label: string): string => {
  const node = design.nodes.find((candidate) => candidate.label === label);
  if (!node) throw new Error(`No node labelled "${label}" in ${designPath}`);
  return node.id;
};

const withRateLimit = (design: Design, nodeId: string, rateLimitRps: number): Design => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? { ...node, rateLimitRps } : node)),
});

const solveAt = (design: Design, workload: WorkloadInput, trafficFactor: number): SolveResult => {
  const result = solveWithRetryStorm(
    { design, workload, registryVersion: REGISTRY_VERSION, trafficFactor },
    { components: COMPONENT_REGISTRY },
  );
  if (result.status !== "converged") {
    throw new Error(
      `The solve at ${trafficFactor}× ended "${result.status}", so its figures are not a fixed point`,
    );
  }
  return result;
};

const readCheckoutFailingShare = (result: SolveResult, shoppersId: string): number => {
  const checkout = result.nodes[shoppersId]?.byRequestClass?.[CHECKOUT_REQUEST_CLASS_ID];
  if (!checkout)
    throw new Error(`The solve has no "${CHECKOUT_REQUEST_CLASS_ID}" at the Shoppers node`);
  return checkout.errorRate;
};

const formatPercent = (share: number): string => `${(share * 100).toFixed(1)}%`;
const formatApproximatePercent = (share: number): string => `≈${Math.round(share * 100)}%`;

const readDesign = (): { design: Design; workload: WorkloadInput } => {
  const parsed = parseDesignText(readFileSync(designPath, "utf8"));
  const workload = toWorkload(parsed.document);
  if (!workload) throw new Error(`${designPath} has no workload`);
  return { design: fromDesignDocument(parsed.document), workload };
};

const { design, workload } = readDesign();
const shoppersId = findNodeId(design, SHOPPERS_LABEL);
const raisedDesign = withRateLimit(
  design,
  findNodeId(design, PAYMENT_PROVIDER_LABEL),
  RAISED_RATE_LIMIT_RPS,
);

const solveRow = (trafficFactor: number): FailingShareRow[] => {
  const defaultLimit = solveAt(design, workload, trafficFactor);
  const limitRaised = solveAt(raisedDesign, workload, trafficFactor);
  return [
    {
      trafficFactor,
      series: SERIES.checkoutDefaultLimit,
      failingShare: readCheckoutFailingShare(defaultLimit, shoppersId),
    },
    {
      trafficFactor,
      series: SERIES.checkoutLimitRaised,
      failingShare: readCheckoutFailingShare(limitRaised, shoppersId),
    },
    { trafficFactor, series: SERIES.allRequests, failingShare: defaultLimit.system.errorRate },
  ];
};

const stepCount = (LAST_TRAFFIC_FACTOR - FIRST_TRAFFIC_FACTOR) / TRAFFIC_STEP;
const trafficFactors = Array.from(
  { length: stepCount + 1 },
  (_, index) => FIRST_TRAFFIC_FACTOR + index * TRAFFIC_STEP,
);
const rows = trafficFactors.flatMap(solveRow);
const peakRows = solveRow(PEAK_TRAFFIC_FACTOR);

const readShare = (
  source: readonly FailingShareRow[],
  series: SeriesName,
  trafficFactor: number,
): number => {
  const row = source.find(
    (candidate) => candidate.series === series && candidate.trafficFactor === trafficFactor,
  );
  if (!row) throw new Error(`No ${series} figure at ${trafficFactor}×`);
  return row.failingShare;
};

const findFirstRise = (series: SeriesName): FailingShareRow => {
  const baseline = readShare(rows, series, FIRST_TRAFFIC_FACTOR);
  const rise = rows.find(
    (row) => row.series === series && row.failingShare > baseline + RISE_ABOVE_BASELINE,
  );
  if (!rise) throw new Error(`${series} never leaves its baseline`);
  return rise;
};

const tooHigh = rows.find((row) => row.failingShare > FAILING_SHARE_CAP);
if (tooHigh)
  throw new Error(
    `${tooHigh.series} reaches ${formatPercent(tooHigh.failingShare)}, above the y-axis cap`,
  );

const paymentLimitRise = findFirstRise(SERIES.checkoutDefaultLimit);
const cartStoreRise = findFirstRise(SERIES.checkoutLimitRaised);
const peakCheckoutShare = readShare(peakRows, SERIES.checkoutDefaultLimit, PEAK_TRAFFIC_FACTOR);
const peakAllRequestsShare = readShare(peakRows, SERIES.allRequests, PEAK_TRAFFIC_FACTOR);
const lastShare = (series: SeriesName): number => readShare(rows, series, LAST_TRAFFIC_FACTOR);

const formatTraffic = (trafficFactor: number): string => `${trafficFactor}×`;
const peakLabel = formatTraffic(Number(PEAK_TRAFFIC_FACTOR.toFixed(1)));

const title = `Share of checkouts that fail, ${FIRST_TRAFFIC_FACTOR}× to ${LAST_TRAFFIC_FACTOR}× traffic`;
const description = [
  `On the payment provider's default limit, checkout failures stay near zero until ${formatTraffic(paymentLimitRise.trafficFactor - TRAFFIC_STEP)} traffic,`,
  `then reach ${formatApproximatePercent(peakCheckoutShare)} at the ${peakLabel} Black Friday peak and ${formatPercent(lastShare(SERIES.checkoutDefaultLimit))} at ${formatTraffic(LAST_TRAFFIC_FACTOR)}.`,
  `With the limit raised to ${RAISED_RATE_LIMIT_RPS} a second they stay near zero until the cart store breaks at ${formatTraffic(cartStoreRise.trafficFactor)}, and reach ${formatPercent(lastShare(SERIES.checkoutLimitRaised))} at ${formatTraffic(LAST_TRAFFIC_FACTOR)}.`,
  `The share of all requests that fail is ${formatApproximatePercent(peakAllRequestsShare)} at the peak and ${formatPercent(lastShare(SERIES.allRequests))} at ${formatTraffic(LAST_TRAFFIC_FACTOR)}.`,
  `Above ${formatTraffic(RULE_OF_THUMB_FROM_TRAFFIC_FACTOR)} the figures rest on rule-of-thumb rates.`,
].join(" ");

const xScale = { domain: [FIRST_TRAFFIC_FACTOR, LAST_TRAFFIC_FACTOR], nice: false };
const yScale = { domain: [0, FAILING_SHARE_CAP], nice: false };
const xAxisTraffic = {
  field: "trafficFactor",
  type: "quantitative",
  scale: xScale,
  axis: null,
} as const;
const yAxisShare = {
  field: "failingShare",
  type: "quantitative",
  scale: yScale,
  axis: null,
} as const;
const seriesColour = {
  field: "series",
  type: "nominal",
  scale: { domain: Object.values(SERIES), range: ["var(--s1)", "var(--s2)", "var(--s3)"] },
  legend: null,
} as const;

const endRows = Object.values(SERIES).map((series) => ({
  trafficFactor: LAST_TRAFFIC_FACTOR,
  failingShare: lastShare(series),
  lines: series
    .split(", ")
    .map((part, index, parts) => (index < parts.length - 1 ? `${part},` : part)),
}));

const spec: TopLevelSpec = {
  $schema: "https://vega.github.io/schema/vega-lite/v6.json",
  width: PLOT_WIDTH,
  height: PLOT_HEIGHT,
  autosize: { type: "none" },
  padding: { left: 40, top: 71, right: 79, bottom: 48 },
  background: "var(--surface)",
  title: {
    text: title,
    subtitle: `1× = the shop's average minute. Payment default: 100 requests/s.`,
    anchor: "middle",
    frame: "bounds",
    offset: 23,
    dx: -24,
    fontSize: 13,
    fontWeight: 600,
    color: "var(--ink)",
    subtitleFontSize: 10.5,
    subtitleColor: "var(--ink-2)",
    subtitlePadding: 4,
  },
  config: { font: FONT_FAMILY, aria: false, view: { stroke: null } },
  layer: [
    {
      data: { values: [{ from: RULE_OF_THUMB_FROM_TRAFFIC_FACTOR, to: LAST_TRAFFIC_FACTOR }] },
      mark: { type: "rect", color: "var(--band)" },
      encoding: {
        x: { field: "from", type: "quantitative", scale: xScale, axis: null },
        x2: { field: "to" },
      },
    },
    {
      data: {
        values: [{ trafficFactor: (RULE_OF_THUMB_FROM_TRAFFIC_FACTOR + LAST_TRAFFIC_FACTOR) / 2 }],
      },
      mark: {
        type: "text",
        text: ["rule-of-thumb", "rates"],
        fontSize: 10,
        lineHeight: 12,
        color: "var(--ink-2)",
        baseline: "top",
        dy: 4,
        y: 0,
      },
      encoding: { x: xAxisTraffic },
    },
    {
      data: { values: [0, 0.1, 0.2, 0.3, 0.4].map((failingShare) => ({ failingShare })) },
      mark: { type: "rule", color: "var(--grid)", strokeWidth: 1 },
      encoding: { y: yAxisShare },
    },
    {
      data: {
        values: [0, 0.1, 0.2, 0.3, 0.4].map((failingShare) => ({
          failingShare,
          label: `${failingShare * 100}%`,
        })),
      },
      mark: {
        type: "text",
        align: "right",
        baseline: "middle",
        dx: -6,
        x: 0,
        fontSize: 10,
        color: "var(--ink-2)",
      },
      encoding: { y: yAxisShare, text: { field: "label" } },
    },
    {
      data: {
        values: trafficFactors
          .filter(Number.isInteger)
          .map((trafficFactor) => ({ trafficFactor, label: formatTraffic(trafficFactor) })),
      },
      mark: {
        type: "text",
        baseline: "top",
        dy: 8,
        y: PLOT_HEIGHT,
        fontSize: 10,
        color: "var(--ink-2)",
      },
      encoding: { x: xAxisTraffic, text: { field: "label" } },
    },
    {
      data: { values: [{ trafficFactor: (FIRST_TRAFFIC_FACTOR + LAST_TRAFFIC_FACTOR) / 2 }] },
      mark: {
        type: "text",
        text: "traffic multiple",
        baseline: "top",
        dy: 26,
        y: PLOT_HEIGHT,
        fontSize: 10,
        color: "var(--ink-2)",
      },
      encoding: { x: xAxisTraffic },
    },
    {
      data: { values: [{ trafficFactor: PEAK_TRAFFIC_FACTOR }] },
      mark: { type: "rule", color: "var(--ink-2)", strokeWidth: 1, strokeDash: [3, 3] },
      encoding: { x: xAxisTraffic },
    },
    {
      data: { values: [{ trafficFactor: PEAK_TRAFFIC_FACTOR }] },
      mark: {
        type: "text",
        text: [
          `Black Friday peak, ${peakLabel}`,
          `${formatApproximatePercent(peakCheckoutShare)} of checkouts fail`,
          `${formatApproximatePercent(peakAllRequestsShare)} of all requests fail`,
        ],
        align: "right",
        baseline: "top",
        dx: -5,
        dy: 4,
        y: 0,
        fontSize: 10,
        lineHeight: 13,
        color: "var(--ink)",
      },
      encoding: { x: xAxisTraffic },
    },
    {
      data: { values: rows },
      mark: { type: "line", strokeWidth: 2, strokeJoin: "round", interpolate: "linear" },
      encoding: { x: xAxisTraffic, y: yAxisShare, color: seriesColour },
    },
    {
      data: { values: [peakRows[0], peakRows[2]] },
      mark: {
        type: "point",
        filled: true,
        size: 50,
        opacity: 1,
        stroke: "var(--surface)",
        strokeWidth: 2,
      },
      encoding: { x: xAxisTraffic, y: yAxisShare, color: seriesColour },
    },
    {
      data: {
        values: [
          {
            ...paymentLimitRise,
            lines: ["payment limit,", formatTraffic(paymentLimitRise.trafficFactor)],
          },
        ],
      },
      mark: {
        type: "text",
        align: "right",
        baseline: "bottom",
        dx: -2,
        dy: -20,
        fontSize: 10,
        lineHeight: 12,
        color: "var(--ink)",
      },
      encoding: { x: xAxisTraffic, y: yAxisShare, text: { field: "lines" } },
    },
    {
      data: {
        values: [
          {
            trafficFactor: cartStoreRise.trafficFactor,
            failingShare: CART_STORE_LABEL_SHARE,
            lines: ["cart store,", formatTraffic(cartStoreRise.trafficFactor)],
          },
        ],
      },
      mark: {
        type: "text",
        align: "left",
        baseline: "top",
        dx: 4,
        fontSize: 10,
        lineHeight: 12,
        color: "var(--ink)",
      },
      encoding: { x: xAxisTraffic, y: yAxisShare, text: { field: "lines" } },
    },
    {
      data: {
        values: [
          {
            trafficFactor: cartStoreRise.trafficFactor,
            from: cartStoreRise.failingShare,
            to: CART_STORE_LABEL_SHARE,
          },
        ],
      },
      mark: { type: "rule", color: "var(--ink-2)", strokeWidth: 1 },
      encoding: {
        x: xAxisTraffic,
        y: { field: "from", type: "quantitative", scale: yScale, axis: null },
        y2: { field: "to" },
      },
    },
    {
      data: { values: endRows },
      mark: {
        type: "text",
        align: "left",
        baseline: "middle",
        dx: 8,
        fontSize: 10.5,
        lineHeight: 12.5,
        color: "var(--ink)",
      },
      encoding: { x: xAxisTraffic, y: yAxisShare, text: { field: "lines" } },
    },
  ],
};

const escapeXml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const view = new View(parse(compile(spec).spec), { renderer: "none" });
const rendered = await view.toSVG();
const openingTag = /^<svg[^>]*>/.exec(rendered)?.[0];
if (!openingTag) throw new Error("Vega's output does not start with an <svg> tag");
const viewBox = /viewBox="([^"]*)"/.exec(openingTag)?.[1];
if (!viewBox) throw new Error("Vega's <svg> tag has no viewBox");
const [, , width, height] = viewBox.split(" ");

const header = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}" role="img" aria-labelledby="t d">`,
  `<title id="t">${escapeXml(title)}</title>`,
  `<desc id="d">${escapeXml(description)}</desc>`,
  STYLE,
].join("\n");

writeFileSync(chartPath, `${header}\n${rendered.slice(openingTag.length)}\n`);

for (const trafficFactor of trafficFactors) {
  const shares = Object.values(SERIES).map((series) =>
    formatPercent(readShare(rows, series, trafficFactor)),
  );
  process.stdout.write(`${formatTraffic(trafficFactor)}\t${shares.join("\t")}\n`);
}
process.stdout.write(`wrote ${chartPath}\n`);
