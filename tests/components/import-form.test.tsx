import { render, screen, waitFor } from "@testing-library/react";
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

  it("shows nothing to open until the input parses into something", () => {
    render(<ImportForm workspaceId="test-workspace" author={AUTHOR} />);

    // There is no Preview button to disable any more — the form reads the box
    // as it settles. An empty box has produced no read, so the only evidence
    // is the absence of the thing a read would offer.
    expect(screen.queryByRole("button", { name: /save and open/i })).toBeNull();
  });

  /**
   * The fact `isWorthShowing` reads.
   *
   * Both importers hand back a canvas with one `traffic.client` on it whatever
   * they were given, so "did this find anything" cannot be `nodes.length > 0` —
   * which is what it was, and why unparseable JSON offered to open a design
   * containing one client. If either importer ever stops seeding, this fails
   * here rather than by quietly showing a preview of nothing again.
   */
  it("both importers seed exactly one node and no edges for nothing", async () => {
    const [{ importTraces }, { importManifests }, { loadComponentRegistry }] = await Promise.all([
      import("kzkt/design/otel-import/import-traces"),
      import("kzkt/design/kubernetes-import/import-manifests"),
      import("kzkt/registry/loader"),
    ]);

    const traced = importTraces(() => "id", "", loadComponentRegistry());
    const declared = importManifests(() => "id", "");

    expect(traced.design.nodes).toHaveLength(1);
    expect(traced.design.edges).toHaveLength(0);
    expect(declared.design.nodes).toHaveLength(1);
    expect(declared.design.edges).toHaveLength(0);
  });

  it("says so when a settled input reads into nothing", async () => {
    const user = userEvent.setup();
    render(<ImportForm workspaceId="test-workspace" author={AUTHOR} />);

    await user.click(screen.getByRole("textbox"));
    await user.paste("kind: Deployment\n  this is not");

    await waitFor(() => {
      expect(screen.getByText(/nothing in here mapped/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: /save and open/i })).toBeNull();
  });

  it("keeps quiet about an empty box, which nobody has failed at yet", async () => {
    const user = userEvent.setup();
    render(<ImportForm workspaceId="test-workspace" author={AUTHOR} />);

    // Typed and then cleared: the read that found nothing belongs to text that
    // is no longer there, so it stops being shown along with the preview.
    await user.click(screen.getByRole("textbox"));
    await user.paste("nonsense");
    await waitFor(() => {
      expect(screen.getByText(/nothing in here mapped/i)).toBeInTheDocument();
    });

    await user.clear(screen.getByRole("textbox"));

    await waitFor(() => {
      expect(screen.queryByText(/nothing in here mapped/i)).toBeNull();
    });
  });
});
