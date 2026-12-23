import "client-only";

import { ANSWERED_BY_HEADER, GIT_PROVIDER_ANSWER } from "@/git-provider/git-proxy";

import type { Errors, HttpClient } from "isomorphic-git";

const HTTP_OK = 200;

const readText = async (
  body: AsyncIterable<Uint8Array> | Iterable<Uint8Array> | undefined,
): Promise<string> => {
  const decoder = new TextDecoder();
  const words: string[] = [];
  if (body !== undefined) {
    for await (const chunk of body) words.push(decoder.decode(chunk, { stream: true }));
  }
  return words.join("") + decoder.decode();
};

/**
 * `http`, with an answer that is not a 200 thrown here as git's own `HttpError`, and its body on it.
 *
 * `isomorphic-git` 1.41 throws the same error, but for a push it does not wait for the body, so the
 * words of the refusal are lost. It also drops the headers, and one of them says whether the Git
 * provider answered or our own server did.
 */
export const toAnswerReadingHttp = (
  http: HttpClient,
  HttpError: (typeof Errors)["HttpError"],
): HttpClient => ({
  request: async (request) => {
    const response = await http.request(request);
    if (response.statusCode === HTTP_OK) return response;

    const said = await readText(response.body);
    const error = new HttpError(response.statusCode, response.statusMessage, said);
    const isFromGitProvider = response.headers?.[ANSWERED_BY_HEADER] === GIT_PROVIDER_ANSWER;
    throw Object.assign(error, { data: { ...error.data, isFromGitProvider } });
  },
});
