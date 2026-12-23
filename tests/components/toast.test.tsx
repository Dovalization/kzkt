import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { toast, Toaster, toNamedMessage } from "@/components/ui/toast";

const show = (options: Parameters<typeof toast.add>[0]) => {
  act(() => {
    toast.add(options);
  });
};

describe("the close button of a toast", () => {
  it("is there for the keyboard when no pointer is on the toast", async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    show({ title: "Copied the file", type: "success" });
    const close = await screen.findByRole("button", { name: "Close toast" });

    await user.tab();
    await user.tab();
    expect(close).toHaveFocus();
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.queryByText("Copied the file")).not.toBeInTheDocument();
    });
  });
});

const passTime = (milliseconds: number) => {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
};

/** A pointer press carries a click count; a press from the keyboard carries none. */
const pressCloseOf = (title: string) => {
  const card = screen.getByText(title).closest<HTMLElement>("[data-slot=toast]");
  fireEvent.click(within(card as HTMLElement).getByRole("button", { name: "Close toast" }), {
    detail: 1,
  });
};

describe("how long a toast stays", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const action = { children: "Undo" };

  it.each([
    ["a success", { type: "success" }, 5000],
    ["a warning", { type: "warning" }, 10_000],
    ["a success with a button", { type: "success", actionProps: action }, 10_000],
  ] as const)("%s stays that long", (_, options, stays) => {
    render(<Toaster />);
    show({ title: "Message", ...options });

    passTime(stays - 100);
    expect(screen.getByText("Message")).toBeInTheDocument();
    passTime(200);
    expect(screen.queryByText("Message")).not.toBeInTheDocument();
  });

  it("an error stays until it is closed", () => {
    render(<Toaster />);
    show({ title: "Could not commit", type: "error" });

    passTime(120_000);

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("starts again when the pointer leaves", () => {
    render(<Toaster />);
    show({ title: "Copied the file", type: "success" });
    const pile = screen.getByRole("region", { name: "Notifications" });

    passTime(4000);
    fireEvent.mouseEnter(pile);
    passTime(60_000);
    expect(screen.getByText("Copied the file")).toBeInTheDocument();
    fireEvent.mouseLeave(pile);

    passTime(4900);
    expect(screen.getByText("Copied the file")).toBeInTheDocument();
    passTime(200);
    expect(screen.queryByText("Copied the file")).not.toBeInTheDocument();
  });

  it("an error is announced at once", () => {
    render(<Toaster />);
    show({ title: "Could not commit", type: "error" });

    expect(screen.getByRole("alert")).toHaveTextContent("Could not commit");
    // The pile is a polite live region, so the card itself must say nothing.
    expect(screen.getByRole("alertdialog")).toHaveAttribute("aria-live", "off");
  });

  it("the next toast ignores a press for a moment after one closes", () => {
    render(<Toaster />);
    show({ title: "First", type: "warning" });
    show({ title: "Second", type: "warning" });

    pressCloseOf("Second");
    passTime(100);
    pressCloseOf("First");
    expect(screen.getByText("First")).toBeInTheDocument();

    passTime(300);
    pressCloseOf("First");
    passTime(100);
    expect(screen.queryByText("First")).not.toBeInTheDocument();
  });
});

describe("the button of a toast", () => {
  it("does its step, and the message goes", async () => {
    const user = userEvent.setup();
    const takeStep = vi.fn();
    render(<Toaster />);
    show({
      title: "Could not copy",
      type: "error",
      actionProps: { children: "Download", onClick: takeStep },
    });

    await user.click(await screen.findByRole("button", { name: "Download" }));

    expect(takeStep).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
  });
});

describe("a message that names a thing", () => {
  const message = { action: "Could not remove", thing: "the design" };

  it("holds a short name in its title", () => {
    render(<Toaster />);
    show({ ...toNamedMessage({ ...message, name: "checkout" }), type: "error" });

    expect(screen.getByRole("alertdialog", { name: "Could not remove checkout" })).toBeVisible();
  });

  it("holds a long name in its body, so the title does not wrap round it", () => {
    render(<Toaster />);
    const name = "payments-orchestration-and-settlement";
    show({ ...toNamedMessage({ ...message, name }), type: "error" });

    const card = screen.getByRole("alertdialog", { name: "Could not remove the design" });
    expect(card).toHaveAccessibleDescription(expect.stringContaining(name));
  });
});

describe("the button that clears every toast", () => {
  const findClearAll = () => screen.queryByRole("button", { name: "Clear all" });
  const showTwo = () => {
    show({ title: "First", type: "warning" });
    show({ title: "Second", type: "warning" });
  };

  it("is there for two toasts and not for one", () => {
    render(<Toaster />);
    show({ title: "First", type: "warning" });
    expect(findClearAll()).not.toBeInTheDocument();

    show({ title: "Second", type: "warning" });
    expect(findClearAll()).toBeInTheDocument();
  });

  it("closes them all, one after the other from the back", () => {
    vi.useFakeTimers();
    render(<Toaster />);
    showTwo();

    fireEvent.click(findClearAll() as HTMLElement, { detail: 1 });
    passTime(30);
    expect(screen.queryByText("First")).not.toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
    passTime(100);
    expect(screen.queryByText("Second")).not.toBeInTheDocument();
    vi.useRealTimers();
  });

  it("is reached by Tab after the last card, and Enter presses it", async () => {
    const user = userEvent.setup();
    render(<Toaster />);
    showTwo();
    const clearAll = findClearAll() as HTMLElement;
    const tabToClearAll = async (stops: number): Promise<void> => {
      if (stops === 0 || document.activeElement === clearAll) return;
      await user.tab();
      await tabToClearAll(stops - 1);
    };

    await tabToClearAll(6);
    expect(clearAll).toHaveFocus();
    // The newest card is the first stop and the oldest the last, so the button follows both.
    const oldest = screen.getByText("First").closest("[data-slot=toast]") as HTMLElement;
    expect(
      oldest.compareDocumentPosition(clearAll) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(screen.queryByText("First")).not.toBeInTheDocument();
      expect(screen.queryByText("Second")).not.toBeInTheDocument();
    });
  });
});
