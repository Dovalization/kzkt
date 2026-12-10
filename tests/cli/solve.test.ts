import { run } from "kzkt/cli/main";
import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { COMPONENT_REGISTRY, REGISTRY_VERSION } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * `kzkt solve` prints the solve's own numbers. Each design here is solved again
 * the way the app solves it, and every printed row is read back against that
 * answer: status, served and offered rps, and the error rate. The table's
 * layout is for people and may change; these numbers may not.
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

const solveCommand = (...paths: string[]) => {
  const written: string[] = [];
  const exitCode = run(["solve", ...paths], (text) => {
    written.push(text);
  });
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

/** The cells of the row that names a node, split on the gaps between columns. */
const rowFor = (output: string, nodeId: string): string[] => {
  const line = output
    .split("\n")
    .find((each) => each.startsWith(`  ${nodeId} `) || each === `  ${nodeId}`);
  if (line === undefined) throw new Error(`no row for ${nodeId}`);
  return line.trim().split(/ {2,}/);
};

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

/** Every printed row, read back against the app's own solve of the same text. */
const expectTheSolvesFigures = (output: string, text: string) => {
  const { design, solution } = asTheAppWould(text);
  design.nodes.forEach((node) => {
    const state = solution.nodes[node.id];
    if (state === undefined) throw new Error(`the solve has no ${node.id}`);
    const [, status, , served, offered, , , errors] = rowFor(output, node.id);

    expect(status).toBe(state.status);
    // Printed whole at 100 rps and above, to a tenth below.
    const precision = state.servedRps >= 100 ? 0.5 : 0.05;
    expect(Math.abs(Number(served) - state.servedRps)).toBeLessThanOrEqual(precision);
    expect(Math.abs(Number(offered) - state.offeredRps)).toBeLessThanOrEqual(precision);
    expect(Math.abs(Number.parseFloat(errors ?? "") - state.errorRate * 100)).toBeLessThanOrEqual(
      0.005,
    );
  });
};

describe("kzkt solve", () => {
  DESIGNS.forEach((path) => {
    it(`prints the solve's own figures for ${path}`, () => {
      const { exitCode, output } = solveCommand(join(ROOT, path));

      expect(exitCode).toBe(OK);
      expectTheSolvesFigures(output, readFileSync(join(ROOT, path), "utf8"));
    });
  });

  // Every node in the designs above is healthy at the traffic it declares.
  it("prints the status of a node past its capacity", () => {
    const text = readFileSync(join(ROOT, "kzkt/checkout.design.yaml"), "utf8").replace(
      "label: Receipt mailer\n    replicas: 3",
      "label: Receipt mailer\n    replicas: 1",
    );
    const { output } = solveCommand(planted("checkout.design.yaml", text));

    expect(rowFor(output, "mailer")[1]).toBe("saturated");
    expectTheSolvesFigures(output, text);
  });

  it("says a solve did not settle before it prints any figure", () => {
    const { exitCode, output } = solveCommand(
      join(ROOT, "tests/fixtures/cli/unsettled-loop.design.yaml"),
    );

    expect(exitCode).toBe(OK);
    expect(output).toContain("NOT SETTLED (growing");
    expect(output).toContain("(solve.did-not-converge)");
    expect(output.indexOf("NOT SETTLED")).toBeLessThan(output.indexOf("  Node "));
    // A status from an arbitrary round is not a verdict.
    expect(rowFor(output, "client")[1]).toBe("—");
  });

  it("names a value the solve read differently from the design", () => {
    const text = readFileSync(join(ROOT, "kzkt/checkout.design.yaml"), "utf8").replace(
      "      node: orders\n    mode: sync\n    fanout: 1\n",
      "      node: orders\n    mode: sync\n    fanout: 1\n    retry:\n      attempts: 1000000000000000000\n",
    );
    const { output } = solveCommand(planted("checkout.design.yaml", text));

    expect(output).toContain(
      "Attempts on edge-orders is 1000000000000000000, and the solve used 50",
    );
  });

  it("counts a stated setting and a measured one apart from the defaults", () => {
    const text = readFileSync(join(ROOT, "kzkt/checkout.design.yaml"), "utf8").replace(
      "    label: Order ledger\n    replicas: 2\n",
      "    label: Order ledger\n    replicas: 2\n    params:\n      rpsPerReplica: 900\n      serviceTimeP50Ms: 14\n    provenance:\n      serviceTimeP50Ms:\n        source: measured\n",
    );
    const { output } = solveCommand(planted("checkout.design.yaml", text));
    const inputs = rowFor(output, "ledger").at(-1);

    expect(inputs).toMatch(/^1 measured, 1 stated, \d+ default$/);
  });

  it("exits 1 for a file that does not read, and still solves the rest", () => {
    const { exitCode, output } = solveCommand(
      join(ROOT, "tests/format/golden/maximal.design.yaml"),
      join(ROOT, "kzkt/checkout.design.yaml"),
    );

    expect(exitCode).toBe(FOUND);
    expect(output).toContain("maximal.design.yaml — not solved:");
    expect(output).toContain("checkout.design.yaml — The checkout that retries itself down");
  });
});
