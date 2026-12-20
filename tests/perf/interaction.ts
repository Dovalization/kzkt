import { expect } from "@playwright/test";

import { frameIntervals } from "./measure";

import type { Page } from "@playwright/test";

/**
 * The instruments of the interactive measures, on a production build.
 *
 * A production build puts no store on `window`, so `installStores` finds the design store and the
 * interaction store through React's fiber tree, from the board's host element. `recordSolveTimings`
 * wraps the solve worker before the app loads, so each request and each reply has a time, and each
 * reply the time of the frame after it.
 */

interface SolveRequestTiming {
  worker: number;
  id: number;
  kind: string;
  trafficFactor: number | undefined;
  at: number;
}

interface SolveReplyTiming {
  worker: number;
  id: number;
  kind: string;
  at: number;
  drawnAt: number | undefined;
}

interface SolveTimings {
  requests: SolveRequestTiming[];
  replies: SolveReplyTiming[];
}

interface Selection {
  nodes: Set<string>;
  edges: Set<string>;
  groups: Set<string>;
}

interface PerfStores {
  design: {
    getState: () => {
      design: { layout?: unknown };
      dispatch: (
        command: { op: "setParam"; nodeId: string; key: string; value: number },
        label: string,
      ) => void;
      undo: () => void;
    };
    subscribe: (listener: () => void) => () => void;
  };
  interaction: {
    getState: () => { setSelection: (selection: Selection) => void };
  };
}

interface FiberNode {
  memoizedProps?: { value?: unknown };
  return?: FiberNode | null;
}

declare global {
  interface Window {
    __solveTimings?: SolveTimings;
    __perfStores?: PerfStores;
  }
}

/**
 * An init script: wraps `Worker` before the app loads, so that each solve request and each reply
 * has a time. A reply also gets the time of the second frame after it, by which the board has drawn
 * the answer. Playwright runs the function as source in the page, so it uses nothing from this file.
 */
export const recordSolveTimings = (): void => {
  const timings: SolveTimings = { requests: [], replies: [] };
  window.__solveTimings = timings;
  const workers = { count: 0 };
  const OriginalWorker = window.Worker;
  const onmessage = Object.getOwnPropertyDescriptor(OriginalWorker.prototype, "onmessage");

  class TimedWorker extends OriginalWorker {
    constructor(scriptURL: string | URL, options?: WorkerOptions) {
      super(scriptURL, options);
      const worker = workers.count;
      workers.count += 1;
      const post = OriginalWorker.prototype.postMessage.bind(this) as (
        message: unknown,
        ...rest: unknown[]
      ) => void;

      Object.defineProperty(this, "postMessage", {
        value: (
          message: { id?: number; kind?: string; input?: { trafficFactor?: number } },
          ...rest: unknown[]
        ) => {
          timings.requests.push({
            worker,
            id: message.id ?? -1,
            kind: message.kind ?? "",
            trafficFactor: message.input?.trafficFactor,
            at: performance.now(),
          });
          post(message, ...rest);
        },
      });

      Object.defineProperty(this, "onmessage", {
        configurable: true,
        get: () => onmessage?.get?.call(this) as unknown,
        set: (handler: ((event: MessageEvent) => void) | null) => {
          onmessage?.set?.call(this, (event: MessageEvent<{ id?: number; kind?: string }>) => {
            const reply: SolveReplyTiming = {
              worker,
              id: event.data.id ?? -1,
              kind: event.data.kind ?? "",
              at: performance.now(),
              drawnAt: undefined,
            };
            timings.replies.push(reply);
            requestAnimationFrame(() => {
              requestAnimationFrame((drawnAt) => {
                reply.drawnAt = drawnAt;
              });
            });
            handler?.call(this, event);
          });
        },
      });
    }
  }

  window.Worker = TimedWorker;
};

/** Finds the two stores through React's fiber tree, from the board's host, and keeps them. */
export const installStores = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => {
    const host = document.querySelector(".board");
    const fiberKey = host && Object.keys(host).find((key) => key.startsWith("__reactFiber$"));
    if (!host || !fiberKey) return false;

    const found: Partial<PerfStores> = {};
    const walk: { fiber: FiberNode | null | undefined } = {
      fiber: (host as unknown as Record<string, FiberNode>)[fiberKey],
    };
    while (walk.fiber) {
      const value = walk.fiber.memoizedProps?.value as
        { getState?: () => Record<string, unknown> } | undefined;
      const state = typeof value?.getState === "function" ? value.getState() : undefined;
      // The nearest provider is the one the board reads.
      if (state && "design" in state && "dispatch" in state) {
        found.design ??= value as PerfStores["design"];
      }
      if (state && "camera" in state && "gesture" in state) {
        found.interaction ??= value as PerfStores["interaction"];
      }
      walk.fiber = walk.fiber.return;
    }

    if (!found.design || !found.interaction) return false;
    window.__perfStores = { design: found.design, interaction: found.interaction };
    return true;
  });
};

/** Pauses the traffic animation with the button of the traffic bar, so the board draws on demand. */
export const pauseAnimation = async (page: Page): Promise<void> => {
  const freeze = page.getByRole("button", { name: "Freeze the flow animation" });
  const animate = page.getByRole("button", { name: "Animate the flow" });
  await expect(freeze.or(animate)).toBeVisible();
  if (await freeze.isVisible()) await freeze.click();
  await expect(animate).toBeVisible();
};

/** Selects a node by its id, which opens it in the inspector. */
export const selectNodeById = (page: Page, nodeId: string): Promise<void> =>
  page.evaluate((id) => {
    const interaction = window.__perfStores?.interaction;
    if (!interaction) throw new Error("installStores did not run");
    interaction
      .getState()
      .setSelection({ nodes: new Set([id]), edges: new Set(), groups: new Set() });
  }, nodeId);

/**
 * Frame intervals while the mouse wheel pans and zooms over the canvas: a plain wheel pans, and a
 * wheel with Control zooms, as `viewport-controls.ts` reads them.
 */
export const panAndZoomFrames = async (page: Page, durationMs: number): Promise<number[]> => {
  const box = await page.locator(".board canvas").boundingBox();
  if (!box) throw new Error("The board has no canvas");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const sampling = frameIntervals(page, durationMs);
  const done = { value: false };
  void sampling.then(() => {
    done.value = true;
  });

  const gesture = async (step: number): Promise<void> => {
    if (done.value) return;
    if (step % 2 === 0) {
      await page.mouse.wheel(step % 4 === 0 ? 40 : -40, 30);
    } else {
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, step % 4 === 1 ? 60 : -60);
      await page.keyboard.up("Control");
    }
    await page.waitForTimeout(16);
    await gesture(step + 1);
  };
  await gesture(0);
  return sampling;
};

/**
 * Milliseconds from an edit of the p50 service time in the inspector to the frame that draws its
 * answer, and the solve round trip of that answer. The node must be selected, and its inspector open.
 */
export const editToAnswer = (
  page: Page,
  serviceTimeMs: number,
): Promise<{ editToAnswer: number; roundTrip: number }> =>
  page.evaluate(
    (value) =>
      new Promise<{ editToAnswer: number; roundTrip: number }>((resolve, reject) => {
        const timings = window.__solveTimings;
        const label = [...document.querySelectorAll("label")].find((candidate) =>
          candidate.textContent?.trim().startsWith("Service time (p50)"),
        );
        const input = label && document.getElementById(label.htmlFor);
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        if (!timings || !(input instanceof HTMLInputElement) || !setValue) {
          reject(new Error("No solve timings, or no service time in the inspector"));
          return;
        }

        const editedAt = performance.now();
        setValue.call(input, String(value));
        input.dispatchEvent(new Event("input", { bubbles: true }));

        const check = () => {
          const request = timings.requests.find(
            (each) => each.kind === "solve" && each.at >= editedAt,
          );
          const reply =
            request &&
            timings.replies.find(
              (each) => each.worker === request.worker && each.id === request.id,
            );
          if (request && reply?.drawnAt !== undefined) {
            resolve({ editToAnswer: reply.drawnAt - editedAt, roundTrip: reply.at - request.at });
            return;
          }
          if (performance.now() - editedAt > 30_000) {
            reject(new Error("No answer within 30 seconds of the edit"));
            return;
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
    serviceTimeMs,
  );

/**
 * The round trip of the headroom ladder that an edit starts: from its first rung request to the
 * reply of its last. The edit goes through the design store, as the inspector's does, so the traffic
 * strip stays open. Headroom must be asked already, and it asks again one live answer after the edit.
 *
 * The pool posts a batch's successor inside the handler of its last reply, so once every rung
 * request since the edit has a reply, no later batch is coming and the ladder is whole.
 */
export const headroomLadderRoundTrip = (
  page: Page,
  nodeId: string,
  serviceTimeMs: number,
): Promise<number> =>
  page.evaluate(
    ({ id, value }) =>
      new Promise<number>((resolve, reject) => {
        const timings = window.__solveTimings;
        const store = window.__perfStores?.design;
        if (!timings || !store) {
          reject(new Error("No solve timings, or no design store"));
          return;
        }

        const editedAt = performance.now();
        store
          .getState()
          .dispatch({ op: "setParam", nodeId: id, key: "serviceTimeP50Ms", value }, "perf edit");

        const check = () => {
          const rungs = timings.requests.filter(
            (each) => each.kind === "rung" && each.at >= editedAt,
          );
          const replies = rungs.map((rung) =>
            timings.replies.find((each) => each.worker === rung.worker && each.id === rung.id),
          );
          const firstRequestAt = rungs[0]?.at;
          const isWhole = rungs.length > 0 && replies.every((reply) => reply !== undefined);
          if (firstRequestAt !== undefined && isWhole) {
            const lastReplyAt = Math.max(...replies.map((reply) => reply?.at ?? 0));
            resolve(lastReplyAt - firstRequestAt);
            return;
          }
          if (performance.now() - editedAt > 60_000) {
            reject(new Error("No whole ladder within 60 seconds of the edit"));
            return;
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
    { id: nodeId, value: serviceTimeMs },
  );

/**
 * During a drag of the traffic slider, the milliseconds from the slider showing a value to the frame
 * that draws the answer for that value. The slider moves one step each frame, from 1× to 4× and
 * back. A value whose answer the solver skipped, because a newer one was waiting, has no lag. The
 * traffic strip must be open.
 */
export const trafficDragLags = (
  page: Page,
  durationMs: number,
): Promise<{ lags: number[]; shown: number }> =>
  page.evaluate(
    (duration) =>
      new Promise<{ lags: number[]; shown: number }>((resolve, reject) => {
        const timings = window.__solveTimings;
        const slider = document.querySelector<HTMLInputElement>(
          '#traffic-strip input[type="range"]',
        );
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        if (!timings || !slider || !setValue) {
          reject(new Error("No solve timings, or no traffic slider"));
          return;
        }

        const ascending = Array.from({ length: 13 }, (_, index) => 1 + index * 0.25);
        const sweep = [...ascending, ...[...ascending].reverse().slice(1, -1)];
        const shown: { value: number; at: number }[] = [];
        const startedAt = performance.now();
        const step = { index: 0 };

        const measureLags = () => {
          const lags = timings.requests
            .filter((request) => request.kind === "solve" && request.at >= startedAt)
            .flatMap((request) => {
              const reply = timings.replies.find(
                (each) => each.worker === request.worker && each.id === request.id,
              );
              const shownAt = [...shown]
                .reverse()
                .find((each) => each.value === request.trafficFactor && each.at <= request.at)?.at;
              return reply?.drawnAt !== undefined && shownAt !== undefined
                ? [reply.drawnAt - shownAt]
                : [];
            });
          resolve({ lags, shown: shown.length });
        };

        const onFrame = () => {
          if (performance.now() - startedAt >= duration) {
            // The answers still in flight when the drag stops.
            setTimeout(measureLags, 3_000);
            return;
          }
          const value = sweep[step.index % sweep.length] ?? 1;
          step.index += 1;
          // Before the event: React answers an input event at once, so its request can come first.
          shown.push({ value, at: performance.now() });
          setValue.call(slider, String(value));
          slider.dispatchEvent(new Event("input", { bubbles: true }));
          requestAnimationFrame(onFrame);
        };
        requestAnimationFrame(onFrame);
      }),
    durationMs,
  );

/**
 * Milliseconds from the arrange button to the frame that draws the new layout. Then it undoes the
 * arrange, so that the next run starts from the same layout.
 */
export const arrangeTime = async (page: Page): Promise<number> => {
  const elapsed = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const store = window.__perfStores?.design;
        const button = document.querySelector<HTMLButtonElement>('[aria-label="Arrange by flow"]');
        if (!store || !button) {
          reject(new Error("No design store, or no arrange button"));
          return;
        }

        const before = JSON.stringify(store.getState().design.layout);
        const startedAt = performance.now();
        const unsubscribe = store.subscribe(() => {
          if (JSON.stringify(store.getState().design.layout) === before) return;
          unsubscribe();
          requestAnimationFrame(() => {
            requestAnimationFrame((drawnAt) => {
              resolve(drawnAt - startedAt);
            });
          });
        });
        button.click();
        setTimeout(() => {
          unsubscribe();
          reject(new Error("Arrange moved no card within 30 seconds"));
        }, 30_000);
      }),
  );

  await page.evaluate(() => {
    window.__perfStores?.design.getState().undo();
  });
  return elapsed;
};
