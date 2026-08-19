import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { type ShareOwner, SharePanel } from "@/components/canvas/share-panel";

/**
 * Rendering and local interaction only — inviting, removing and changing
 * visibility all call real Server Actions (`@/app/designs/actions`), which
 * this suite never exercises, the same restraint `import-form.test.tsx`
 * takes with `createDesignFrom`. What's worth proving without a network call:
 * the dialog opens, the people list names everyone with access, the
 * public-role sub-choice only appears under "Public", and — since the whole
 * point of the Save button — that nothing is sendable until something changed.
 */

const OWNER: ShareOwner = { name: "Owner Person", email: "owner@example.test", image: null };

const renderPanel = (props: Partial<Parameters<typeof SharePanel>[0]> = {}) =>
  render(
    <SharePanel
      designId="design-1"
      designTitle="Checkout"
      owner={OWNER}
      visibility="private"
      publicRole={null}
      collaborators={[]}
      {...props}
    />,
  );

const open = async () => {
  await userEvent.click(screen.getByRole("button", { name: /share/i }));
};

const chooseVisibility = async (label: string) => {
  await userEvent.click(screen.getByRole("combobox", { name: "Who can access this design" }));
  await userEvent.click(await screen.findByRole("option", { name: label }));
};

describe("SharePanel", () => {
  it("starts closed", () => {
    renderPanel();

    expect(screen.queryByText(/Share “Checkout”/)).not.toBeInTheDocument();
  });

  it("names the design it is about", async () => {
    renderPanel({ designTitle: "Ingest write path" });
    await open();

    expect(screen.getByText(/Share “Ingest write path”/)).toBeInTheDocument();
  });

  it("shows the visibility this design already has", async () => {
    renderPanel({ visibility: "restricted" });
    await open();

    expect(screen.getByRole("combobox", { name: "Who can access this design" })).toHaveTextContent(
      "Restricted",
    );
  });

  it("only shows the public-role choice once public is selected", async () => {
    renderPanel();
    await open();

    expect(
      screen.queryByRole("combobox", { name: "Role for anyone with the link" }),
    ).not.toBeInTheDocument();
  });

  it("shows the public-role choice for a design already public", async () => {
    renderPanel({ visibility: "public", publicRole: "editor" });
    await open();

    expect(
      screen.getByRole("combobox", { name: "Role for anyone with the link" }),
    ).toHaveTextContent("Editor");
  });

  it("lists the owner alongside collaborators, by name and falling back to email", async () => {
    renderPanel({
      visibility: "restricted",
      collaborators: [
        { userId: "u1", role: "editor", name: "Alice", email: "alice@example.test", image: null },
        { userId: "u2", role: "viewer", name: null, email: "bob@example.test", image: null },
      ],
    });
    await open();

    // Asserted per row rather than per string: "Viewer" also appears in the
    // invite select, and a role on the wrong person's line would satisfy a
    // document-wide `getByText`. Labels, not the raw `CollaboratorRole` enum —
    // the list used to print "editor" beside a capitalised "Owner".
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent ?? "");

    expect(rows).toEqual([
      expect.stringContaining("Owner Person"),
      expect.stringContaining("Alice"),
      expect.stringContaining("bob@example.test"),
    ]);
    expect(rows[0]).toContain("Owner");
    expect(rows[1]).toContain("Editor");
    expect(rows[2]).toContain("Viewer");
  });

  it("makes a collaborator's role a button, and the owner's not one", async () => {
    renderPanel({
      collaborators: [
        { userId: "u1", role: "viewer", name: "Alice", email: "a@example.test", image: null },
      ],
    });
    await open();

    // The NAME says which way pressing it goes — "Viewer" alone does not
    // announce that the button promotes rather than demotes. It was a native
    // `title`, which reaches neither keyboard nor touch; asking by role is what
    // proves the replacement actually labels the control.
    expect(screen.getByRole("button", { name: "Make Alice editor" })).toHaveTextContent("Viewer");
    expect(screen.queryByRole("button", { name: /Make Owner Person/ })).not.toBeInTheDocument();
  });

  it("offers no way to remove the owner", async () => {
    renderPanel({
      collaborators: [
        { userId: "u1", role: "viewer", name: "Alice", email: "a@example.test", image: null },
      ],
    });
    await open();

    expect(screen.getByRole("button", { name: "Remove Alice" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove Owner Person/ })).not.toBeInTheDocument();
  });

  it("keeps Save disabled until a visibility choice actually changes", async () => {
    renderPanel();
    await open();

    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    await chooseVisibility("Restricted");

    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("reveals the public-role choice on selection, before anything is saved", async () => {
    renderPanel();
    await open();
    await chooseVisibility("Public");

    // Choosing is a draft — the select appears immediately, and Save is what
    // would send it anywhere.
    expect(
      screen.getByRole("combobox", { name: "Role for anyone with the link" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("disables Invite until an email is typed", async () => {
    renderPanel();
    await open();

    expect(screen.getByRole("button", { name: "Invite" })).toBeDisabled();

    await userEvent.type(screen.getByPlaceholderText("Email address"), "new@example.test");

    expect(screen.getByRole("button", { name: "Invite" })).toBeEnabled();
  });
});
