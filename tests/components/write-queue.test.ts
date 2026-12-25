import { describe, expect, it, vi } from "vitest";

import { createWriteQueue } from "@/components/canvas/write-queue";

const wait = (forMs: number) => new Promise<void>((resolve) => setTimeout(resolve, forMs));

/** A queue with no other tab beside it. */
const runAtOnce = (step: () => Promise<void>): Promise<void> => step();

describe("the queue of one binding", () => {
  it("stops after an answer that takes two turns with a gap between them", async () => {
    const queue = createWriteQueue(() => undefined, runAtOnce);
    const turns: string[] = [];
    const answer = async () => {
      await queue.runInQueue(async () => {
        turns.push("first");
        await wait(5);
      });
      await wait(20);
      await queue.runInQueue(() => {
        turns.push("second");
        return Promise.resolve();
      });
    };
    const answering = queue.addAnswer(answer());

    await queue.stop();
    expect(turns).toEqual(["first", "second"]);
    await answering;
  });

  it("does nothing after it, and tells who asked", async () => {
    const queue = createWriteQueue(() => undefined, runAtOnce);
    await queue.stop();
    const work = vi.fn(() => Promise.resolve());

    await queue.enqueue(work);
    await expect(queue.runInQueue(work)).rejects.toMatchObject({ code: "change-in-progress" });
    expect(work).not.toHaveBeenCalled();
  });

  it("goes on after work that failed", async () => {
    const onFailure = vi.fn();
    const queue = createWriteQueue(onFailure, runAtOnce);
    const work = vi.fn(() => Promise.resolve());
    await queue.enqueue(() => Promise.reject(new Error("no space")));
    await queue.enqueue(work);

    expect(onFailure).toHaveBeenCalledWith(new Error("no space"));
    expect(work).toHaveBeenCalled();
  });
});
