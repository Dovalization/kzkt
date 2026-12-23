/** `next/headers` for a request with no header and no cookie. */
export const headersOfAnEmptyRequest = () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: () => undefined }),
});
