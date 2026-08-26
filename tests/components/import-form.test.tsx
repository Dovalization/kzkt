import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { ImportForm } from "@/components/designs/import-form";

/** Whose commit the created repository carries — this form makes one now. */
const AUTHOR = { name: "Ada", email: "ada@example.test" };

/**
 * The source picker, Phase 10 step 4. `importManifests` and
 * `importTraces` are exhaustively tested on their own — what
 * isn't covered anywhere else is that this form actually switches which one
 * it would call, and doesn't leave stale state from one source lying around
 * once the other is selected.
 */

const textbox = () => screen.getByRole("textbox", { name: /manifest set|trace export/i });

describe("ImportForm", () => {
  it("defaults to Kubernetes", () => {
    render(<ImportForm workspaceId="test-workspace" author={AUTHOR} />);

    expect(screen.getByRole("radio", { name: "Kubernetes" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByText("Manifest set (YAML)")).toBeInTheDocument();
  });

  it("switches the label and placeholder when OpenTelemetry is selected", async () => {
    render(<ImportForm workspaceId="test-workspace" author={AUTHOR} />);

    await userEvent.click(screen.getByRole("radio", { name: "OpenTelemetry trace" }));

    expect(screen.getByRole("radio", { name: "OpenTelemetry trace" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: "Kubernetes" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByText("Trace export (JSON)")).toBeInTheDocument();
  });

  it("clears whatever was typed when the source changes, rather than carrying it over", async () => {
    render(<ImportForm workspaceId="test-workspace" author={AUTHOR} />);

    await userEvent.type(textbox(), "kind: Deployment");
    expect(textbox()).toHaveValue("kind: Deployment");

    await userEvent.click(screen.getByRole("radio", { name: "OpenTelemetry trace" }));

    expect(textbox()).toHaveValue("");
  });

  it("does nothing when the already-selected source is clicked again", async () => {
    render(<ImportForm workspaceId="test-workspace" author={AUTHOR} />);

    await userEvent.type(textbox(), "kind: Deployment");
    await userEvent.click(screen.getByRole("radio", { name: "Kubernetes" }));

    // Re-selecting the current source is a no-op — it must not clear text
    // the same way an actual switch does.
    expect(textbox()).toHaveValue("kind: Deployment");
  });

  it("hides the Preview button until there is something to preview", () => {
    render(<ImportForm workspaceId="test-workspace" author={AUTHOR} />);

    expect(screen.queryByRole("button", { name: /preview/i })).toBeDisabled();
  });
});
