import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { readImportFile } from "@/components/designs/read-import-file";

const TRACE_LINE = '{"resourceSpans":[]}';

describe("readImportFile", () => {
  it("reads a plain file as its text", async () => {
    expect(await readImportFile(new Blob([TRACE_LINE]))).toEqual({
      kind: "text",
      text: TRACE_LINE,
    });
  });

  it("decompresses a gzip file before reading it", async () => {
    const lines = `${TRACE_LINE}\n${TRACE_LINE}\n`;

    expect(await readImportFile(new Blob([gzipSync(lines)]))).toEqual({
      kind: "text",
      text: lines,
    });
  });

  it("reads an empty file as empty text", async () => {
    expect(await readImportFile(new Blob([]))).toEqual({ kind: "text", text: "" });
  });

  it("refuses a file that starts like gzip and is not", async () => {
    const broken = new Blob([new Uint8Array([0x1f, 0x8b, 0x00, 0x01])]);

    expect(await readImportFile(broken)).toEqual({ kind: "damaged-gzip" });
  });

  it("says that a file which the browser cannot read is unreadable", async () => {
    const gone = new Blob([TRACE_LINE]);
    gone.arrayBuffer = () => Promise.reject(new DOMException("gone", "NotReadableError"));

    expect(await readImportFile(gone)).toEqual({ kind: "unreadable" });
  });
});
