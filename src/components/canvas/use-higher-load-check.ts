"use client";

import { useEffect, useMemo, useState } from "react";

import { solveWithRetryStorm } from "kzkt/simulation/solver";

import {
  type CheckedRung,
  findHigherLoadLoss,
  type HigherLoadLoss,
  listCheckTrafficFactors,
} from "@/simulation/higher-load-check";

import { cancelWorker } from "./cancel-worker";
import { describeWorkerError } from "./describe-worker-error";
import { components } from "./registry";

import type { SolveReply, SolveRequest } from "./solve-protocol";
import type { SolveInput, SolveResult } from "kzkt/simulation/output";

export interface LoadCheckRequest {
  current: SolveInput;
  candidate: SolveInput;
}

export type HigherLoadCheck =
  | { kind: "none" }
  | { kind: "checking"; trafficFactors: number[] }
  | { kind: "checked"; trafficFactors: number[]; loss: HigherLoadLoss | undefined };

type Settled = Pick<SolveResult, "system" | "status">;

interface RungAsk {
  trafficFactor: number;
  side: "current" | "candidate";
  input: SolveInput;
}

const isWorkerAvailable = typeof Worker !== "undefined";

const getPoolSize = (): number => Math.min(4, Math.max(1, navigator.hardwareConcurrency - 2));

const listRungAsks = (request: LoadCheckRequest): RungAsk[] =>
  listCheckTrafficFactors(request.current.trafficFactor ?? 1).flatMap((trafficFactor) => [
    { trafficFactor, side: "current", input: { ...request.current, trafficFactor } },
    { trafficFactor, side: "candidate", input: { ...request.candidate, trafficFactor } },
  ]);

const buildCheckedRungs = (asks: readonly RungAsk[], answers: readonly Settled[]): CheckedRung[] =>
  listCheckTrafficFactors(0)
    .map((trafficFactor) => {
      const answerFor = (side: RungAsk["side"]) =>
        answers[asks.findIndex((ask) => ask.trafficFactor === trafficFactor && ask.side === side)];
      const current = answerFor("current");
      const candidate = answerFor("candidate");
      return current && candidate ? { trafficFactor, current, candidate } : undefined;
    })
    .filter((rung) => rung !== undefined);

const solveInline = (asks: readonly RungAsk[]): CheckedRung[] =>
  buildCheckedRungs(
    asks,
    asks.map((ask) => solveWithRetryStorm(ask.input, { components, shouldCheckBurst: false })),
  );

/**
 * Solves the design now and the design a fix would make at each traffic multiple above the slider,
 * and says where the fix starts to serve less. The solves run on a pool of workers that lives as
 * long as the request, so a new preview drops the old one's late replies with its workers.
 */
export function useHigherLoadCheck(request: LoadCheckRequest | undefined): HigherLoadCheck {
  const [answered, setAnswered] = useState<
    { request: LoadCheckRequest; rungs: CheckedRung[] } | undefined
  >(undefined);
  const asks = useMemo(() => (request ? listRungAsks(request) : []), [request]);
  const inlineRungs = useMemo(() => (isWorkerAvailable ? undefined : solveInline(asks)), [asks]);

  useEffect(() => {
    const hasWorkToSend = isWorkerAvailable && request !== undefined && asks.length > 0;
    if (!hasWorkToSend) return;

    const workers = [...Array(Math.min(getPoolSize(), asks.length)).keys()].map(
      () => new Worker(new URL("./solve.worker.ts", import.meta.url), { type: "module" }),
    );
    const answers: Settled[] = [];
    const pending = [...asks.keys()];
    const finish = (rungs: CheckedRung[]): void => {
      setAnswered({ request, rungs });
    };
    const askNext = (worker: Worker): void => {
      const id = pending.shift();
      const ask = id === undefined ? undefined : asks[id];
      if (id === undefined || !ask) return;
      const message: SolveRequest = { id, kind: "system", input: ask.input };
      worker.postMessage(message);
    };

    workers.forEach((worker) => {
      worker.onmessage = (event: MessageEvent<SolveReply>) => {
        if (event.data.kind !== "system") return;
        answers[event.data.id] = { system: event.data.system, status: event.data.status };
        if (answers.filter(Boolean).length === asks.length) {
          finish(buildCheckedRungs(asks, answers));
          return;
        }
        askNext(worker);
      };
      worker.onerror = (event) => {
        console.error(
          "A fix check worker failed; checking on the main thread instead.",
          describeWorkerError(event),
        );
        finish(solveInline(asks));
      };
      askNext(worker);
    });

    return () => {
      workers.forEach(cancelWorker);
    };
  }, [request, asks]);

  if (!request || asks.length === 0) return { kind: "none" };
  const trafficFactors = listCheckTrafficFactors(request.current.trafficFactor ?? 1);
  const rungs = inlineRungs ?? (answered?.request === request ? answered.rungs : undefined);
  if (!rungs) return { kind: "checking", trafficFactors };
  return { kind: "checked", trafficFactors, loss: findHigherLoadLoss(rungs) };
}
