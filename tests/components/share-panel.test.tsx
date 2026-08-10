import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { SharePanel } from "@/components/canvas/share-panel";

/**
 * Rendering and local interaction only — inviting, removing and changing
 * visibility all call real Server Actions (`@/app/designs/actions`), which
 * this suite never exercises, the same restraint `import-form.test.tsx`
 * takes with `createDesignFrom`. What's worth proving without a network call:
 * the panel opens, the public-role sub-choice only appears under "Public",
 * and the collaborator list renders what it's given.
 */

const open = async () => {
  await userEvent.click(screen.getByRole("button", { name: /share/i }));
};

describe("SharePanel", () => {
  it("starts closed", () => {
    render(
      <SharePanel designId="design-1" visibility="private" publicRole={null} collaborators={[]} />,
    );

    expect(screen.queryByText("Share this design")).not.toBeInTheDocument();
  });

  it("shows the visibility this design already has as selected", async () => {
    render(
      <SharePanel
        designId="design-1"
        visibility="restricted"
        publicRole={null}
        collaborators={[]}
      />,
    );
    await open();

    expect(screen.getByRole("radio", { name: /restricted/i })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^private/i })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: /^public/i })).not.toBeChecked();
  });

  it("only shows the public-role choice once public is selected", async () => {
    render(
      <SharePanel designId="design-1" visibility="private" publicRole={null} collaborators={[]} />,
    );
    await open();

    expect(screen.queryByText("Role for anyone with the link")).not.toBeInTheDocument();
  });

  it("shows the public-role choice for a design already public", async () => {
    render(
      <SharePanel designId="design-1" visibility="public" publicRole="editor" collaborators={[]} />,
    );
    await open();

    expect(
      screen.getByRole("combobox", { name: "Role for anyone with the link" }),
    ).toHaveTextContent("Editor");
  });

  it("lists collaborators by name, falling back to email", async () => {
    render(
      <SharePanel
        designId="design-1"
        visibility="restricted"
        publicRole={null}
        collaborators={[
          { userId: "u1", role: "editor", name: "Alice", email: "alice@example.test" },
          { userId: "u2", role: "viewer", name: null, email: "bob@example.test" },
        ]}
      />,
    );
    await open();

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("bob@example.test")).toBeInTheDocument();
    expect(screen.getByText("editor")).toBeInTheDocument();
    expect(screen.getByText("viewer")).toBeInTheDocument();
  });

  it("disables Invite until an email is typed", async () => {
    render(
      <SharePanel designId="design-1" visibility="private" publicRole={null} collaborators={[]} />,
    );
    await open();

    expect(screen.getByRole("button", { name: "Invite" })).toBeDisabled();

    await userEvent.type(screen.getByPlaceholderText("Email address"), "new@example.test");

    expect(screen.getByRole("button", { name: "Invite" })).toBeEnabled();
  });
});
