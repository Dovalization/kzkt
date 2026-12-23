import "client-only";

import type { HttpClient } from "isomorphic-git";

/** How long a request waits with no byte arriving or leaving. */
export const SILENCE_LIMIT_MS = 30_000;

/**
 * The slowest upload that is waited for. `fetch` says nothing about an upload until the answer
 * starts, so a request with a body buys its time by its size.
 */
const SLOWEST_UPLOAD_BYTES_PER_MS = 32;

export class RepositorySilentError extends Error {
  override name = "RepositorySilentError";

  constructor() {
    super("The repository took too long to respond.");
  }
}

/** `work`, or a `RepositorySilentError` that aborts the request after `limitMs`. */
const waitWithin = <T>(
  work: Promise<T>,
  limitMs: number,
  controller: AbortController,
): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const silence = new RepositorySilentError();
      controller.abort(silence);
      reject(silence);
    }, limitMs);
    void work.then(resolve, reject).finally(() => {
      clearTimeout(timer);
    });
  });

/**
 * The whole body, with the limit on each wait and not on the whole of it.
 *
 * It is read here and not by `isomorphic-git`, which takes an error in the middle of a body for the
 * end of it: a list of branches that stopped half way read as a repository with fewer branches, and
 * a fetch then removed the others.
 */
const readWithin = async (
  body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
  limitMs: number,
  controller: AbortController,
): Promise<Uint8Array[]> => {
  const chunks =
    Symbol.asyncIterator in body ? body[Symbol.asyncIterator]() : body[Symbol.iterator]();
  const read: Uint8Array[] = [];

  for (;;) {
    const next = await waitWithin(Promise.resolve(chunks.next()), limitMs, controller);
    if (next.done === true) return read;
    read.push(next.value);
  }
};

/** The chunks of a body again, once they were read. */
async function* replay(chunks: Uint8Array[]): AsyncIterableIterator<Uint8Array> {
  yield* chunks;
}

/**
 * `http`, with a limit on silence. Without it a request that never ends holds whatever waits for it,
 * the clone's turn among them, in this tab and in every other one.
 */
export const toSilenceLimitedHttp = (http: HttpClient): HttpClient => ({
  request: async (request) => {
    const controller = new AbortController();
    const upload: Uint8Array[] = [];
    if (request.body !== undefined) {
      for await (const chunk of request.body) upload.push(chunk);
    }
    const uploadBytes = upload.reduce((size, chunk) => size + chunk.byteLength, 0);

    const response = await waitWithin(
      http.request({
        ...request,
        // Read above to know its size, so it is handed on again.
        ...(request.body !== undefined && { body: replay(upload) }),
        fetchOptions: { signal: controller.signal },
      }),
      SILENCE_LIMIT_MS + uploadBytes / SLOWEST_UPLOAD_BYTES_PER_MS,
      controller,
    );

    return {
      ...response,
      ...(response.body !== undefined && {
        body: replay(await readWithin(response.body, SILENCE_LIMIT_MS, controller)),
      }),
    };
  },
});
