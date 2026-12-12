/** The first two bytes of every gzip stream (RFC 1952). */
const GZIP_MAGIC_BYTES = [0x1f, 0x8b] as const;

/**
 * A chosen file as text, decompressed first when it is gzip. A trace export is often saved as
 * `.jsonl.gz`, and read as text its bytes map to nothing.
 */
export const readImportFile = async (file: Blob): Promise<string> => {
  const head = new Uint8Array(await file.slice(0, GZIP_MAGIC_BYTES.length).arrayBuffer());
  const isGzip = GZIP_MAGIC_BYTES.every((byte, index) => head[index] === byte);
  if (!isGzip) return await file.text();

  const decompressed = file.stream().pipeThrough(new DecompressionStream("gzip"));
  return await new Response(decompressed).text();
};
