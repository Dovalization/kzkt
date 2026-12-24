const toHex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const fromDeflated = async (deflated: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> => {
  const inflated = new Blob([deflated]).stream().pipeThrough(new DecompressionStream("deflate"));
  return await new Response(inflated).arrayBuffer();
};

/** Whether these are the bytes of the loose object with this name: git names an object by its SHA-1. */
export const hasGitObjectName = async (
  deflated: Uint8Array<ArrayBuffer>,
  oid: string,
): Promise<boolean> => {
  try {
    return toHex(await crypto.subtle.digest("SHA-1", await fromDeflated(deflated))) === oid;
  } catch {
    return false;
  }
};
