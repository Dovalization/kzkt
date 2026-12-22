import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { toast, Toaster } from "@/components/ui/toast";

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
