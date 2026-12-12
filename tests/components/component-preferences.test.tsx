import { beforeEach, describe, expect, it, vi } from "vitest";

/** A fresh module per test, because the starred set is cached for the life of the page. */
const loadPreferences = async () => {
  vi.resetModules();
  return await import("@/components/canvas/component-preferences");
};

beforeEach(() => {
  localStorage.clear();
});

describe("palette favourites kept under the format's earlier component ids", () => {
  it("gives a component starred under its old id back under its new id", async () => {
    localStorage.setItem("kzkt.palette.starred", JSON.stringify(["cache.redis", "worker"]));
    const { getFavouritesSnapshot } = await loadPreferences();

    expect([...getFavouritesSnapshot()].sort()).toEqual(["cache", "worker"]);
  });

  it("counts insertions under the new id, and adds an old id's count to the new one's", async () => {
    localStorage.setItem(
      "kzkt.palette.insertions",
      JSON.stringify({ service: { "compute.app_server": 3, "app-server": 2, "net.sidecar": 1 } }),
    );
    const { readInsertionCounts, recordInsertion } = await loadPreferences();

    expect(Object.fromEntries(readInsertionCounts("service"))).toEqual({
      "app-server": 5,
      sidecar: 1,
    });

    recordInsertion("service", "app-server");
    expect(JSON.parse(localStorage.getItem("kzkt.palette.insertions") ?? "{}")).toEqual({
      service: { "app-server": 6, sidecar: 1 },
    });
  });

  it("keeps an id that the format never renamed", async () => {
    localStorage.setItem("kzkt.palette.starred", JSON.stringify(["someone.elses"]));
    const { getFavouritesSnapshot } = await loadPreferences();

    expect([...getFavouritesSnapshot()]).toEqual(["someone.elses"]);
  });
});
