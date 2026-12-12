import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { COMPONENT_REGISTRY, SCENARIOS } from "kzkt/registry/loader";
import {
  buildLadderKey,
  planLadder,
  readLadder,
  type LadderInput,
  type RungSummary,
} from "kzkt/simulation/traffic-sweep";
import { benchWorkload, fullPoolTree, retriedTree } from "../../../../tests/bench/designs";

const checkout = SCENARIOS.get("checkout.fan-out")!;
const inputs: Record<string, LadderInput> = {
  "checkout.fan-out": {
    design: buildScenarioStarterDesign(checkout),
    workload: checkout.workload,
    registryVersion: "bench",
  },
  "51 nodes, each edge retried": {
    design: retriedTree(51),
    workload: benchWorkload,
    registryVersion: "bench",
  },
  "251 nodes, each edge retried": {
    design: retriedTree(251),
    workload: benchWorkload,
    registryVersion: "bench",
  },
  "51 nodes, a full thread pool": {
    design: fullPoolTree(51),
    workload: benchWorkload,
    registryVersion: "bench",
  },
};

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/** The plan on a pool, as `use-ladder-pool.ts` follows it: a batch out, all back, the next batch. */
const onPool = async (workers: Worker[], input: LadderInput) => {
  const known = new Map<string, RungSummary>();
  let nextId = 0;
  for (;;) {
    const step = planLadder(known);
    if (step.kind === "read") return { reading: step.reading, solves: known.size };
    const queue = [...step.solves];
    await Promise.all(
      workers.map(async (worker) => {
        for (let solve = queue.shift(); solve; solve = queue.shift()) {
          const id = nextId++;
          const summary = await new Promise<RungSummary>((resolve) => {
            worker.onmessage = (event) => {
              if (event.data.id === id) resolve(event.data.summary);
            };
            worker.postMessage({
              id,
              input: { ...input, trafficFactor: solve.trafficFactor },
              from: solve.from,
            });
          });
          known.set(buildLadderKey(solve), summary);
        }
      }),
    );
  }
};

(globalThis as any).measure = async (workerUrl: string, poolSizes: number[], repeats: number) => {
  const rows: Record<string, Record<string, number | string>> = {};
  for (const [name, input] of Object.entries(inputs)) {
    const inline = readLadder(input, COMPONENT_REGISTRY);
    const inlineTimes = [...Array(repeats).keys()].map(() => {
      const start = performance.now();
      readLadder(input, COMPONENT_REGISTRY);
      return performance.now() - start;
    });
    rows[name] = { "one thread": Math.round(median(inlineTimes)) };
    for (const size of poolSizes) {
      const workers = [...Array(size).keys()].map(() => new Worker(workerUrl));
      const warm = await onPool(workers, input);
      if (JSON.stringify(warm.reading) !== JSON.stringify(inline))
        rows[name]![`pool ${size}`] = "DIFFERENT READING";
      const times: number[] = [];
      for (let i = 0; i < repeats; i++) {
        const start = performance.now();
        await onPool(workers, input);
        times.push(performance.now() - start);
      }
      rows[name]![`pool ${size}`] ??= Math.round(median(times));
      rows[name]!.solves = warm.solves;
      workers.forEach((worker) => worker.terminate());
    }
  }
  return { cores: navigator.hardwareConcurrency, rows };
};
