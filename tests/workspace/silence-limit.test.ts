import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RepositorySilentError, toSilenceLimitedHttp } from "@/workspace/storage/silence-limit";

import type { HttpClient } from "isomorphic-git";

type Answer = Awaited<ReturnType<HttpClient["request"]>>;

const answerWith = (body: AsyncIterable<Uint8Array>): Answer => ({
  url: "u",
  statusCode: 200,
  statusMessage: "OK",
  body: body as AsyncIterableIterator<Uint8Array>,
});

const never = <T>(): Promise<T> => new Promise<T>(() => {});

/** A server that answers nothing, and remembers what would abort its request. */
const silentServer = () => {
  const sent: { signal?: AbortSignal } = {};
  const http: HttpClient = {
    request: async (request) => {
      sent.signal = (request.fetchOptions as { signal: AbortSignal }).signal;
      return await never<Answer>();
    },
  };
  return { sent, http };
};

/** What came of `work`, without waiting for it. */
const watch = (work: Promise<unknown>) => {
  const outcome: { error?: unknown; isDone: boolean } = { isDone: false };
  void work.then(
    () => {
      outcome.isDone = true;
    },
    (error: unknown) => {
      outcome.isDone = true;
      outcome.error = error;
    },
  );
  return outcome;
};

const readAll = async (answer: Answer): Promise<number> => {
  const chunks: Uint8Array[] = [];
  for await (const chunk of answer.body ?? []) chunks.push(chunk);
  return chunks.length;
};

describe("a request with a limit on silence", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fails and aborts where nothing answers for 30 seconds", async () => {
    const { sent, http } = silentServer();
    const outcome = watch(toSilenceLimitedHttp(http).request({ url: "u" }));

    await vi.advanceTimersByTimeAsync(29_999);
    expect(outcome.isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(outcome.error).toBeInstanceOf(RepositorySilentError);
    expect(sent.signal?.aborted).toBe(true);
  });

  it("goes on for as long as bytes arrive, however long the whole takes", async () => {
    async function* slowly() {
      for (const size of [1, 2, 3, 4]) {
        await new Promise((resolve) => setTimeout(resolve, 20_000));
        yield new Uint8Array(size);
      }
    }
    const http: HttpClient = { request: async () => answerWith(slowly()) };
    const read = toSilenceLimitedHttp(http).request({ url: "u" }).then(readAll);

    await vi.advanceTimersByTimeAsync(80_000);

    expect(await read).toBe(4);
  });

  it("fails where the bytes stop in the middle", async () => {
    async function* stopping() {
      yield new Uint8Array(1);
      await never();
    }
    const http: HttpClient = { request: async () => answerWith(stopping()) };
    const outcome = watch(toSilenceLimitedHttp(http).request({ url: "u" }).then(readAll));

    await vi.advanceTimersByTimeAsync(30_000);

    expect(outcome.error).toBeInstanceOf(RepositorySilentError);
  });

  it("hands the whole body of the request on, after it read it for its size", async () => {
    const sent: number[] = [];
    const http: HttpClient = {
      request: async (request) => {
        for await (const chunk of request.body ?? []) sent.push(chunk.byteLength);
        return { url: "u", statusCode: 200, statusMessage: "OK" };
      },
    };
    // A stream that can be read once, as the one from the git client.
    async function* upload() {
      yield new Uint8Array(3);
      yield new Uint8Array(5);
    }

    await toSilenceLimitedHttp(http).request({ url: "u", method: "POST", body: upload() });

    expect(sent).toEqual([3, 5]);
  });

  // A megabyte at 32 KB a second is about 33 seconds more.
  it("waits longer for the answer to a large upload", async () => {
    const { http } = silentServer();
    const body = [new Uint8Array(1_048_576)] as unknown as AsyncIterableIterator<Uint8Array>;
    const outcome = watch(toSilenceLimitedHttp(http).request({ url: "u", method: "POST", body }));

    await vi.advanceTimersByTimeAsync(62_000);
    expect(outcome.isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);

    expect(outcome.error).toBeInstanceOf(RepositorySilentError);
  });
});
