import { describe, expect, it } from "vitest";

import { readImportSource } from "@/components/designs/detect-import-source";

describe("the kind of a file to import, by what is in it", () => {
  it.each([
    ["schema: kzkt/design@1\ntitle: A\n", "design"],
    ["# a comment\nschema: sdc/design@5\n", "design"],
    ["title: A\nnodes:\n  a: {}\n", "design"],
    ['{ "resourceSpans": [] }', "otel"],
    ['\n{"resourceSpans":[]}\n{"resourceSpans":[]}\n', "otel"],
    ["apiVersion: apps/v1\nkind: Deployment\n", "kubernetes"],
    ['{ "kind": "Deployment" }', "kubernetes"],
    ["anything else", "kubernetes"],
  ])("reads %j as %s", (text, source) => {
    expect(readImportSource(text)).toBe(source);
  });
});
