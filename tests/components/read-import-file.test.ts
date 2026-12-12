import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { readImportFile } from "@/components/designs/read-import-file";

const TRACE_LINE = '{"resourceSpans":[]}';

describe("readImportFile", () => {
  it("reads a plain file as its text", async () => {
    expect(await readImportFile(new Blob([TRACE_LINE]))).toBe(TRACE_LINE);
  });

  it("decompresses a gzip file before reading it", async () => {
    const lines = `${TRACE_LINE}\n${TRACE_LINE}\n`;

    expect(await readImportFile(new Blob([gzipSync(lines)]))).toBe(lines);
  });

  it("reads an empty file as empty text", async () => {
    expect(await readImportFile(new Blob([]))).toBe("");
  });

  it("refuses a file that starts like gzip and is not", async () => {
    const broken = new Blob([new Uint8Array([0x1f, 0x8b, 0x00, 0x01])]);

    await expect(readImportFile(broken)).rejects.toThrow();
  });
});
