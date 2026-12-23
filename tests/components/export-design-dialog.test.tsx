import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/designs",
  useSearchParams: () => new URLSearchParams(),
}));

import { ExportDesignDialog } from "@/components/designs/export-design-dialog";

const DESIGN_TEXT = "schema: sdc/design@5\ntitle: Checkout\n";

const renderDialog = (readText: () => Promise<string | undefined>) =>
  render(
    <ExportDesignDialog
      fileName="checkout.design.yaml"
      readText={readText}
      trigger={<button type="button">Export</button>}
    />,
  );

const designFile = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Design file" });

describe("ExportDesignDialog", () => {
  it("reads the file only when it opens, then shows its text", async () => {
    const user = userEvent.setup();
    const readText = vi.fn(async () => DESIGN_TEXT);
    renderDialog(readText);

    expect(readText).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => {
      expect(designFile()).toHaveValue(DESIGN_TEXT);
    });
    expect(readText).toHaveBeenCalledTimes(1);
  });

  it("opens at the top of the file, not at its end", async () => {
    const user = userEvent.setup();
    renderDialog(async () => DESIGN_TEXT);

    await user.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => {
      expect(designFile()).toHaveValue(DESIGN_TEXT);
    });
    expect(designFile().selectionStart).toBe(0);
  });

  it("copies the text to the clipboard", async () => {
    const user = userEvent.setup();
    renderDialog(async () => DESIGN_TEXT);

    await user.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => {
      expect(designFile()).toHaveValue(DESIGN_TEXT);
    });
    await user.click(screen.getByRole("button", { name: "Copy" }));

    await expect(navigator.clipboard.readText()).resolves.toBe(DESIGN_TEXT);
  });

  it("says in the dialog that the browser refused the copy, and how to go on", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    renderDialog(async () => DESIGN_TEXT);

    await user.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => {
      expect(designFile()).toHaveValue(DESIGN_TEXT);
    });
    await user.click(screen.getByRole("button", { name: "Copy" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Could not copy the file.*Download the file instead\./,
    );
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
  });

  it("downloads the text under the file's name", async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue("blob:design");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const downloadedNames: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedNames.push(this.download);
    });
    renderDialog(async () => DESIGN_TEXT);

    await user.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => {
      expect(designFile()).toHaveValue(DESIGN_TEXT);
    });
    await user.click(screen.getByRole("button", { name: "Download" }));

    expect(downloadedNames).toEqual(["checkout.design.yaml"]);
    const [[savedBlob] = []] = createObjectURL.mock.calls;
    await expect(savedBlob?.text()).resolves.toBe(DESIGN_TEXT);
  });

  it("says so when the file cannot be read, and offers neither action", async () => {
    const user = userEvent.setup();
    renderDialog(async () => undefined);

    await user.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => {
      expect(designFile()).toHaveAttribute("placeholder", "This design could not be read.");
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The file of this design is not in this browser.",
    );
    expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Copy" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
  });

  it("does not read for ever where the storage refuses the read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    renderDialog(async () =>
      Promise.reject(new DOMException("It is closed.", "InvalidStateError")),
    );

    await user.click(screen.getByRole("button", { name: "Export" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This browser could not use its storage.",
    );
  });
});
