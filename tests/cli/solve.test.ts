import { solveSource } from "kzkt/cli/check";
import { run } from "kzkt/cli/main";
import { buildNodeRows, type NodeRow } from "kzkt/cli/solve-report";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, REGISTRY_VERSION, RULES } from "kzkt/registry/loader";
import { toPastBreakFigure, toPastBreakShare } from "kzkt/simulation/past-the-break";
import { solve } from "kzkt/simulation/solver";
import { STATUS_LABEL } from "kzkt/simulation/status-label";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * `kzkt solve` prints the solve's own numbers. Each design here is solved again
 * the way the app solves it, and every row the command builds is read back
 * against that answer: status, served and offered rps, and the error rate. Then
 * each printed line is checked to carry its row. The table's layout is for
 * people and may change; these numbers may not.
 */

const ROOT = join(import.meta.dirname, "..", "..");
const OK = 0;
const FOUND = 1;

const DESIGNS = [
  "tests/format/golden/checkout.fan-out.design.yaml",
  "tests/format/golden/collab.live-room.design.yaml",
  "tests/format/golden/feed.read-path.design.yaml",
  "tests/format/golden/ingest.write-path.design.yaml",
  "kzkt/checkout.design.yaml",
  "docs/evidence/testbeds/product-audit/stress/tree-100.design.yaml",
];

const CHECKOUT = join(ROOT, "kzkt/checkout.design.yaml");

const solveCommand = (paths: readonly string[], isColour = false) => {
  const written: string[] = [];
  const exitCode = run(
    ["solve", ...paths],
    (text) => {
      written.push(text);
    },
    { isColour },
  );
  return { exitCode, output: written.join("") };
};

/** What the app would solve for the same text. */
const asTheAppWould = (text: string) => {
  const document = parseDesignText(text).document;
  const design = fromDesignDocument(document);
  const workload = toWorkload(document);
  if (workload === undefined) throw new Error("the design declares no workload");
  return {
    design,
    solution: solve(
      { design, workload, registryVersion: REGISTRY_VERSION },
      { components: COMPONENT_REGISTRY },
    ),
  };
};

/** The rows the command builds for a text, through its own read and solve. */
const rowsFor = (text: string): NodeRow[] => {
  const solved = solveSource(
    { design: { designPath: "design.design.yaml" }, designText: text },
    { components: COMPONENT_REGISTRY, rules: RULES },
  );
  if (solved.kind !== "solved") throw new Error(`did not solve: ${solved.reason}`);
  return buildNodeRows({ path: "design.design.yaml", ...solved }, COMPONENT_REGISTRY);
};

const rowOf = (rows: readonly NodeRow[], id: string): NodeRow => {
  const row = rows.find((each) => each.id === id);
  if (row === undefined) throw new Error(`no row for ${id}`);
  return row;
};

/** The printed line of a node: its second cell is the node's short id. */
const lineOf = (output: string, row: NodeRow): string => {
  const line = output.split("\n").find((each) => each.split(/ {2,}/)[2] === row.shortId);
  if (line === undefined) throw new Error(`no line for ${row.id}`);
  return line;
};

/** The output with its line breaks and indents gone, to read wrapped prose. */
const asProse = (output: string): string => output.replaceAll(/\s+/g, " ");

/** A grouped whole number, or a power of ten, back into a number, with any ≈ before it dropped. */
const asNumber = (printed: string): number => Number(printed.replace("≈", "").replaceAll(",", ""));

const sandbox = { root: "" };
afterEach(() => {
  if (sandbox.root !== "") rmSync(sandbox.root, { recursive: true, force: true });
  sandbox.root = "";
});

/** A design written to a fresh folder, for a case the corpus does not hold. */
const planted = (name: string, text: string): string => {
  sandbox.root = mkdtempSync(join(tmpdir(), "kzkt-solve-"));
  const path = join(sandbox.root, name);
  writeFileSync(path, text, "utf8");
  return path;
};

/** Every row, read back against the app's own solve; every line, against its row. */
const expectTheSolvesFigures = (output: string, text: string) => {
  const { design, solution } = asTheAppWould(text);
  const rows = rowsFor(text);
  design.nodes.forEach((node) => {
    const state = solution.nodes[node.id];
    if (state === undefined) throw new Error(`the solve has no ${node.id}`);
    const row = rowOf(rows, node.id);
    const [served = "", offered = served] = row.served.split(" of ");

    expect(row.status).toBe(STATUS_LABEL[state.status]);
    // Printed whole at 100 rps and above, to a tenth below. Past the break, rounded first.
    const toPrintedRate = state.isRatePastBreak ? toPastBreakFigure : (rps: number) => rps;
    const servedRps = toPrintedRate(state.throughputRps);
    const offeredRps = toPrintedRate(state.offeredRps);
    const precision = servedRps >= 100 ? 0.5 : 0.05;
    expect(Math.abs(asNumber(served) - servedRps)).toBeLessThanOrEqual(precision);
    expect(Math.abs(asNumber(offered) - offeredRps)).toBeLessThanOrEqual(precision);
    const isErrorsRounded = state.isPastBreak && state.errorRate > 0 && state.errorRate < 1;
    const errorRate = isErrorsRounded ? toPastBreakShare(state.errorRate) : state.errorRate;
    expect(Math.abs(asNumber(row.errors.replace("%", "")) - errorRate * 100)).toBeLessThanOrEqual(
      0.005,
    );

    const line = lineOf(output, row);
    [row.status, row.served, row.p99, row.errors].forEach((cell) => {
      expect(line).toContain(cell);
    });
  });
};

describe("kzkt solve", () => {
  DESIGNS.forEach((path) => {
    it(`prints the solve's own figures for ${path}`, () => {
      const { exitCode, output } = solveCommand([join(ROOT, path)]);

      expect(exitCode).toBe(OK);
      expectTheSolvesFigures(output, readFileSync(join(ROOT, path), "utf8"));
    });
  });

  // Every node in the designs above is healthy at the traffic it declares.
  it("prints the status of a node past its capacity, and what it turned away", () => {
    const text = readFileSync(CHECKOUT, "utf8").replace(
      "label: Receipt mailer\n    replicas: 3",
      "label: Receipt mailer\n    replicas: 1",
    );
    const { output } = solveCommand([planted("checkout.design.yaml", text)]);
    const mailer = rowOf(rowsFor(text), "mailer");

    expect(mailer.status).toBe("Saturated");
    expect(mailer.served).toMatch(/^≈\d+ of ≈\d+$/);
    expect(asProse(output)).toContain("Busiest Receipt mailer, at ");
    expectTheSolvesFigures(output, text);
  });

  it("rounds a figure past the break, marks it with ≈, and says what the mark means", () => {
    const text = readFileSync(CHECKOUT, "utf8").replace(
      "label: Receipt mailer\n    replicas: 3",
      "label: Receipt mailer\n    replicas: 1",
    );
    const { output } = solveCommand([planted("checkout.design.yaml", text)]);

    expect(asProse(output)).toContain("≈ marks a figure past the break.");
    expect(lineOf(output, rowOf(rowsFor(text), "mailer"))).toContain("≈");
  });

  it("gives the errors of a retry storm, and those before it", () => {
    const text = readFileSync(CHECKOUT, "utf8")
      .replace("  rps: 1200\n", "  rps: 3000\n")
      .replace("    timeoutMs: 36\n", "    timeoutMs: 24\n");

    const { output } = solveCommand([planted("storm.design.yaml", text)]);

    expect(output).toContain("  Errors      ≈100% in a retry storm, ≈70% before it\n");
  });

  it("prints a design that no node strains without a ≈ or its note", () => {
    const { output } = solveCommand([CHECKOUT]);
    // The line about more traffic says "about" with the same sign, and it is no figure of this solve.
    const figures = output.split("\n").filter((line) => !line.endsWith(" the traffic"));

    expect(figures.join("\n")).not.toContain("≈");
  });

  it("says a solve did not settle before it prints any figure", () => {
    const path = join(ROOT, "tests/fixtures/cli/unsettled-loop.design.yaml");
    const { exitCode, output } = solveCommand([path]);

    expect(exitCode).toBe(OK);
    expect(output).toContain("NOT CONVERGED (diverging");
    expect(output).toContain("(solve.did-not-converge)");
    expect(output.indexOf("NOT CONVERGED")).toBeLessThan(output.indexOf("  Throughput "));
    expect(asProse(output)).toContain("Converged no (diverging after");
    expect(output).not.toContain("Busiest");
    const client = rowOf(rowsFor(readFileSync(path, "utf8")), "client");
    expect([client.status, client.p99]).toEqual(["Never settles", "—"]);
    expect(client.utilisation).toBeUndefined();
    expect(asNumber(client.served)).toBeGreaterThan(1e9);
    ["Throughput", "p50", "p99", "Errors", "Cost"].forEach((label) => {
      expect(output).toMatch(new RegExp(`^ {2}${label} +—$`, "m"));
    });
    expect(output).toContain("Throughput is the last iteration's load.");
  });

  it("blanks what the board blanks when a solve does not settle, and gives every node the board's word", () => {
    const text = readFileSync(join(ROOT, "tests/fixtures/cli/unsettled-loop.design.yaml"), "utf8")
      .replace(
        "nodes:\n",
        "nodes:\n  front:\n    componentId: app-server\n    replicas: 1\n  side:\n    componentId: app-server\n    replicas: 1\n",
      )
      .replace(
        "edges:\n",
        "edges:\n  front-client:\n    from:\n      nodeId: front\n    to:\n      nodeId: client\n    mode: sync\n    fanout: 1\n",
      )
      .replace(
        "      entryNodeId: client\n      traffic:\n        share: 1\n",
        "      entryNodeId: front\n      traffic:\n        share: 1\n    other:\n      label: Other\n      entryNodeId: side\n      traffic:\n        share: 1\n",
      );
    const rows = rowsFor(text);

    const onTheLoop = rowOf(rows, "client");
    const waiting = rowOf(rows, "front");
    const outside = rowOf(rows, "side");
    expect([onTheLoop.status, onTheLoop.p99]).toEqual(["Never settles", "—"]);
    expect(waiting.status).not.toBe("Never settles");
    expect(waiting.p99).toBe("—");
    expect(waiting.utilisation).toBeUndefined();
    expect(outside.status).toBe("Healthy");
    expect(outside.p99).not.toBe("—");
    expect(outside.utilisation).toBeDefined();
  });

  it("names a value the solve read differently from the design", () => {
    const text = readFileSync(CHECKOUT, "utf8").replace(
      "      nodeId: orders\n    mode: sync\n    fanout: 1\n",
      "      nodeId: orders\n    mode: sync\n    fanout: 1\n    retry:\n      attempts: 1000000000000000000\n",
    );
    const { output } = solveCommand([planted("checkout.design.yaml", text)]);

    expect(asProse(output)).toContain(
      "Attempts on edge-orders is 1000000000000000000, and the solve used 50",
    );
  });

  it("counts a stated setting and a measured one apart from the defaults", () => {
    const text = readFileSync(CHECKOUT, "utf8").replace(
      "    label: Order ledger\n    replicas: 2\n",
      "    label: Order ledger\n    replicas: 2\n    params:\n      replicaCapacityRps: 900\n      serviceTimeP50Ms: 14\n    provenance:\n      serviceTimeP50Ms:\n        source: measured\n",
    );

    const { output } = solveCommand([planted("checkout.design.yaml", text)]);

    expect(rowOf(rowsFor(text), "ledger").inputs).toBe("1 measured, 1 set by you");
    expect(asProse(output)).toContain(
      "registry default, except on Order ledger (1 measured, 1 set by you).",
    );
  });

  it("lists nodes in the order traffic meets them", () => {
    const ids = rowsFor(readFileSync(CHECKOUT, "utf8")).map((row) => row.id);

    expect(ids[0]).toBe("client");
    expect(ids.indexOf("edge")).toBeLessThan(ids.indexOf("orders"));
    expect(ids.indexOf("notify")).toBeLessThan(ids.indexOf("mailer"));
  });

  it("fits every line in 80 columns", () => {
    const { output } = solveCommand([
      join(ROOT, "tests/format/golden/timeline.fan-out.design.yaml"),
    ]);
    const lines = output.split("\n");
    const text = readFileSync(
      join(ROOT, "tests/format/golden/timeline.fan-out.design.yaml"),
      "utf8",
    );

    expect(lines.filter((line) => [...line].length > 80)).toEqual([]);
    // The longest name gives way rather than the table.
    expect(lineOf(output, rowOf(rowsFor(text), "timelines"))).toContain("…");
  });

  it("tells two nodes with one name apart by their ids, under the table", () => {
    const text = readFileSync(CHECKOUT, "utf8")
      .replace("label: Order records", "label: Order ledger")
      .replace(
        "    label: Order ledger\n    replicas: 2\n",
        "    label: Order ledger\n    replicas: 2\n    params:\n      replicaCapacityRps: 900\n",
      );
    const { output } = solveCommand([planted("checkout.design.yaml", text)]);

    expect(asProse(output)).toContain("except on Order ledger (ledger, 1 set by you).");
  });

  describe("on a design whose ids were minted", () => {
    const text = readFileSync(join(ROOT, "docs/case-study/black-friday-sale.design.yaml"), "utf8");
    const { output } = solveCommand([join(ROOT, "docs/case-study/black-friday-sale.design.yaml")]);
    const rows = rowsFor(text);

    it("prints the name first and whole, and the id cut to seven characters", () => {
      const storefront = rows.find((row) => row.name === "Storefront API");

      expect(storefront?.shortId).toBe(storefront?.id.slice(0, 7));
      expect(lineOf(output, storefront ?? rowOf(rows, ""))).toMatch(
        /^ {2}Storefront API +[0-9a-f]{7} +Healthy/,
      );
      expect(new Set(rows.map((row) => row.shortId)).size).toBe(rows.length);
    });

    it("names a node with no label by what it is", () => {
      const { design } = asTheAppWould(text);
      const unlabelled = design.nodes.filter((node) => node.label === undefined);

      expect(unlabelled.length).toBeGreaterThan(0);
      unlabelled.forEach((node) => {
        expect(rowOf(rows, node.id).name).toBe(COMPONENT_REGISTRY.get(node.componentId)?.title);
      });
    });

    it("names the nodes under the table, with an id only where two share a name", () => {
      const prose = asProse(output);

      expect(prose).toContain("Busiest Storefront API, at ");
      expect(prose).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    });
  });

  it("paints for a terminal without moving a column", () => {
    const plain = solveCommand([CHECKOUT]).output;
    const painted = solveCommand([CHECKOUT], true).output;

    expect(plain).not.toContain("\u001b[");
    expect(painted).toContain("\u001b[32mHealthy\u001b[0m");
    // eslint-disable-next-line no-control-regex -- the escape code is what is under test
    expect(painted.replaceAll(/\u001b\[\d+m/g, "")).toBe(plain);
  });

  it("exits 1 for a file that does not read, and still solves the rest", () => {
    const { exitCode, output } = solveCommand([
      join(ROOT, "tests/format/golden/maximal.design.yaml"),
      CHECKOUT,
    ]);

    expect(exitCode).toBe(FOUND);
    expect(output).toContain("maximal.design.yaml — not solved:");
    expect(output).toContain("The checkout that retries itself down");
  });
});
