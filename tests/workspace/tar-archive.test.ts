import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { toTarArchive } from "@/workspace/tar-archive";

const toBytes = (text: string) => new TextEncoder().encode(text);

const unpack = (archive: Uint8Array): string => {
  const folder = mkdtempSync(join(tmpdir(), "kzkt-tar-"));
  writeFileSync(join(folder, "backup.tar"), archive);
  execFileSync("tar", ["-xf", "backup.tar"], { cwd: folder });
  return folder;
};

describe("a tar archive", () => {
  it("unpacks with tar into the same files, folders made from the paths", () => {
    const longPath = `repository/.git/objects/${"a".repeat(60)}/${"b".repeat(60)}`;
    const folder = unpack(
      toTarArchive(
        [
          { path: "repository/checkout.design.yaml", content: toBytes("title: Checkout\n") },
          { path: "repository/.git/HEAD", content: toBytes("ref: refs/heads/main\n") },
          { path: longPath, content: Uint8Array.from([0x78, 0x01, 0xff]) },
          { path: "empty", content: new Uint8Array() },
        ],
        1_797_000_000,
      ),
    );

    expect(readFileSync(join(folder, "repository/checkout.design.yaml"), "utf8")).toBe(
      "title: Checkout\n",
    );
    expect(readFileSync(join(folder, "repository/.git/HEAD"), "utf8")).toBe(
      "ref: refs/heads/main\n",
    );
    expect([...readFileSync(join(folder, longPath))]).toEqual([0x78, 0x01, 0xff]);
    expect(readFileSync(join(folder, "empty"))).toHaveLength(0);
  });

  it("holds a file name of exactly 100 bytes under a folder", () => {
    const path = `folder/${"n".repeat(100)}`;
    const folder = unpack(toTarArchive([{ path, content: toBytes("held\n") }], 0));

    expect(readFileSync(join(folder, path), "utf8")).toBe("held\n");
  });

  it("refuses a path that ustar cannot hold", () => {
    const tooLong = { path: "x".repeat(101), content: new Uint8Array() };
    expect(() => toTarArchive([tooLong], 0)).toThrow(/too long/);
  });
});
