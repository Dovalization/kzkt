import { createSeedDesign } from "kzkt/design/new-design";
import { describe, expect, it } from "vitest";

import {
  listUnsavedDesigns,
  readUnsavedDesign,
  removeUnsavedDesign,
  writeUnsavedDesign,
} from "@/design/storage/unsaved";

import type { WorkloadInput } from "kzkt/simulation/workload";

/** `sessionStorage` without a DOM. `quota` is the most characters it holds, keys and values both. */
const memoryStorage = (quota = Number.POSITIVE_INFINITY): Storage => {
  const entries = new Map<string, string>();
  const used = (): number =>
    [...entries].reduce((total, [key, value]) => total + key.length + value.length, 0);

  return {
    get length() {
      return entries.size;
    },
    clear: () => {
      entries.clear();
    },
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    removeItem: (key) => {
      entries.delete(key);
    },
    setItem: (key, value) => {
      const previous = entries.get(key)?.length ?? 0;
      if (used() - previous + key.length + value.length > quota) {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      }
      entries.set(key, value);
    },
  };
};

const counter = (): (() => string) => {
  const state = { next: 0 };
  return () => {
    state.next += 1;
    return `node-${state.next}`;
  };
};

const WORKLOAD: WorkloadInput = { rps: 250, segments: [] };

const brandNew = (title: string) => ({
  design: createSeedDesign(counter(), title),
  workload: WORKLOAD,
});

describe("a design kept in the tab", () => {
  it("reads back the design and the workload it was written with", () => {
    const storage = memoryStorage();
    const written = brandNew("Brave otter");

    expect(writeUnsavedDesign(storage, "brave-otter", written)).toEqual({
      success: true,
      data: undefined,
    });

    const read = readUnsavedDesign(storage, "brave-otter");
    expect(read.kind).toBe("found");
    if (read.kind !== "found") return;
    expect(read.unsaved.design.title).toBe("Brave otter");
    expect(read.unsaved.design.nodes.map((node) => node.id)).toEqual(
      written.design.nodes.map((node) => node.id),
    );
    expect(read.unsaved.workload?.rps).toBe(250);
  });

  it("is missing when the tab never kept it", () => {
    expect(readUnsavedDesign(memoryStorage(), "brave-otter")).toEqual({ kind: "missing" });
  });

  it("is unreadable when the stored value is not JSON", () => {
    const storage = memoryStorage();
    storage.setItem("kzkt.unsaved.brave-otter", "{not json");

    expect(readUnsavedDesign(storage, "brave-otter").kind).toBe("unreadable");
  });

  it("is unreadable when the JSON is not the record", () => {
    const storage = memoryStorage();
    storage.setItem("kzkt.unsaved.brave-otter", JSON.stringify({ text: 3 }));

    expect(readUnsavedDesign(storage, "brave-otter").kind).toBe("unreadable");
  });

  it("is unreadable, with the parser's reason, when the text is not a design", () => {
    const storage = memoryStorage();
    storage.setItem("kzkt.unsaved.brave-otter", JSON.stringify({ text: "schema: nonsense\n" }));

    const read = readUnsavedDesign(storage, "brave-otter");
    expect(read.kind).toBe("unreadable");
    if (read.kind !== "unreadable") return;
    expect(read.reason).not.toBe("");
  });

  it("refuses with a sentence a person can act on when the quota is full", () => {
    const storage = memoryStorage(20);

    const written = writeUnsavedDesign(storage, "brave-otter", brandNew("Brave otter"));

    expect(written).toEqual({
      success: false,
      message: "This tab has no room left to keep the design. Download it to keep a copy.",
      statusCode: 507,
    });
    expect(readUnsavedDesign(storage, "brave-otter")).toEqual({ kind: "missing" });
  });

  it("is gone after it is removed", () => {
    const storage = memoryStorage();
    writeUnsavedDesign(storage, "brave-otter", brandNew("Brave otter"));

    removeUnsavedDesign(storage, "brave-otter");

    expect(readUnsavedDesign(storage, "brave-otter")).toEqual({ kind: "missing" });
  });
});

describe("the list of designs in the tab", () => {
  it("names each design by name, with its title, and ignores other keys", () => {
    const storage = memoryStorage();
    writeUnsavedDesign(storage, "velvet-teapot", brandNew("Velvet teapot"));
    writeUnsavedDesign(storage, "brave-otter", brandNew("Brave otter"));
    storage.setItem("kzkt.branch.someone", "main");

    expect(listUnsavedDesigns(storage)).toEqual([
      { name: "brave-otter", title: "Brave otter" },
      { name: "velvet-teapot", title: "Velvet teapot" },
    ]);
  });

  it("keeps an unreadable design in the list, with no title", () => {
    const storage = memoryStorage();
    storage.setItem("kzkt.unsaved.brave-otter", "{not json");

    expect(listUnsavedDesigns(storage)).toEqual([{ name: "brave-otter", title: undefined }]);
  });

  it("is empty for a tab that keeps nothing", () => {
    expect(listUnsavedDesigns(memoryStorage())).toEqual([]);
  });
});
