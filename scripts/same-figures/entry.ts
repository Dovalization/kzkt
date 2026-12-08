import { COMPONENT_REGISTRY } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { readLadder } from "kzkt/simulation/traffic-sweep";

import type { SolveInput } from "kzkt/simulation/output";

/** What a browser engine answers for each input: the solve, and the ladder of the headroom panel. */
const answerAll = (inputs: readonly SolveInput[]): unknown[] =>
  inputs.map((input) => ({
    solved: solve(input, { components: COMPONENT_REGISTRY }),
    ladder: readLadder(input, COMPONENT_REGISTRY),
  }));

Object.assign(globalThis, { answerAll });
