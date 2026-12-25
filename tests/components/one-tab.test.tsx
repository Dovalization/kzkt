import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const turn = vi.hoisted(() => ({
  onWaiting: () => {},
  open: () => {},
}));
vi.mock("@/workspace/storage/design-turn", () => ({
  createDesignTurn: () => ({
    take: (_name: string, waiting: { onWaiting: () => void }) => {
      turn.onWaiting = waiting.onWaiting;
      return new Promise<boolean>((resolve) => {
        turn.open = () => {
          resolve(true);
        };
      });
    },
    release: () => undefined,
  }),
}));

import { OneTab } from "@/components/workspace/one-tab";

beforeEach(() => {
  render(
    <OneTab lockName="a design" thing="design" label="Opening the design…">
      <p>The board</p>
    </OneTab>,
  );
});

describe("a design that is open in another tab", () => {
  it("says so in a region that a screen reader knew before", async () => {
    const region = screen.getAllByRole("status")[0];
    expect(region).not.toHaveTextContent("another tab");

    act(() => {
      turn.onWaiting();
    });
    // The same element, because what a new region holds from its start is not read out.
    expect(region).toBeInTheDocument();
    expect(region).toHaveTextContent("This design is already open in another tab.");
    expect(region).toHaveTextContent("Close it there, and it opens here.");

    turn.open();
    expect(await screen.findByText("The board")).toBeVisible();
    expect(region).toHaveTextContent(/^The design is open$/);
    expect(region).not.toContainElement(screen.getByText("The board"));
  });

  it("says nothing of a design that opened at once", async () => {
    turn.open();
    expect(await screen.findByText("The board")).toBeVisible();
    expect(screen.queryByText("The design is open")).toBeNull();
  });
});
