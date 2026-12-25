import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn<(href: string) => void>();

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

import { scenarios } from "@/components/canvas/registry";
import { OPEN_ON_FIRST_LOAD_KEY } from "@/components/canvas/title-and-location-dialog";
import { StartDesign } from "@/components/designs/start-design";
import { toFileName } from "@/git-provider/design-path";

const author = { name: "Ada", email: "ada@example.com" };

/** A fresh store per test, so one test's designs cannot take another's name. */
const freshStore = () => ({
  workspaceId: (expect.getState().currentTestName ?? "unnamed").replace(/[^a-z0-9]+/gi, "-"),
  addressSegment: "public",
});

const startAndWait = async (starterId: string | undefined): Promise<string> => {
  render(<StartDesign starterId={starterId} store={freshStore()} author={author} />);
  await waitFor(
    () => {
      expect(replace).toHaveBeenCalledOnce();
    },
    { timeout: 10_000 },
  );
  return replace.mock.calls[0]?.[0] ?? "";
};

beforeEach(() => {
  replace.mockClear();
  sessionStorage.clear();
});

describe("starting a design", () => {
  it("opens a design from an example at once, under the example's name, with no window", async () => {
    const starter = scenarios.get("checkout.fan-out");
    if (starter === undefined) throw new Error("the corpus should have checkout.fan-out");

    const href = await startAndWait(starter.id);

    expect(href).toBe(`/designs/local/public/${toFileName(starter.title)}`);
    expect(sessionStorage.getItem(OPEN_ON_FIRST_LOAD_KEY)).toBeNull();
  });

  it("opens a blank design with the window over the board", async () => {
    const href = await startAndWait(undefined);

    expect(sessionStorage.getItem(OPEN_ON_FIRST_LOAD_KEY)).toBe(href);
  });
});
