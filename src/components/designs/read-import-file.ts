/** The first two bytes of every gzip stream (RFC 1952). */
const GZIP_MAGIC_BYTES = [0x1f, 0x8b] as const;

export type ImportFileRead =
  { kind: "text"; text: string } | { kind: "unreadable" } | { kind: "damaged-gzip" };

const readBytes = async (file: Blob): Promise<ArrayBuffer | undefined> => {
  try {
    return await file.arrayBuffer();
  } catch {
    return undefined;
  }
};

/**
 * A chosen file as text, decompressed first when it is gzip. A trace export is often saved as
 * `.jsonl.gz`, and read as text its bytes map to nothing.
 */
export const readImportFile = async (file: Blob): Promise<ImportFileRead> => {
  const bytes = await readBytes(file);
  if (bytes === undefined) return { kind: "unreadable" };

  const head = new Uint8Array(bytes, 0, Math.min(bytes.byteLength, GZIP_MAGIC_BYTES.length));
  const isGzip = GZIP_MAGIC_BYTES.every((byte, index) => head[index] === byte);
  if (!isGzip) return { kind: "text", text: new TextDecoder().decode(bytes) };

  try {
    const decompressed = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return { kind: "text", text: await new Response(decompressed).text() };
  } catch {
    return { kind: "damaged-gzip" };
  }
};
