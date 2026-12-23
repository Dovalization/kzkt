import { expect, waitFor } from "storybook/test";

import { ImportForm } from "@/components/designs/import-form";
import { readRepositories } from "@/workspace/storage/workspace";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Bring a system you already run into the canvas, from what you already have.
 *
 * Two sources, and both parse ENTIRELY in the browser — Kubernetes manifests
 * and OpenTelemetry traces are read by pure modules with no server in the loop.
 * That is why the preview below is real in a story: the same code that runs in
 * the app produces it, and only the final save is a Server Action.
 *
 * Two steps rather than one, deliberately. Confirming a preview you have read
 * is a different act from pasting something and hoping; an import that went
 * straight to a saved design would make "what did that turn into" a question
 * you answer by undoing.
 */
const meta = {
  title: "App/ImportForm",
  component: ImportForm,
  tags: ["autodocs"],
  args: {
    home: {
      store: { workspaceId: "story-import", addressSegment: "ada" },
      author: { name: "Ada Lovelace", email: "ada@example.com" },
    },
  },
  decorators: [
    (Story) => (
      <div className="w-[560px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ImportForm>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A manifest set that maps cleanly — a Deployment, a StatefulSet, and the
 * Service that names it.
 *
 * Lifted from `tests/design/kubernetes-import-manifests.test.ts` rather than written
 * here, so the story and the importer's own tests describe the same input.
 */
const MANIFESTS = [
  `
kind: Deployment
metadata:
  name: checkout-api
  labels:
    app: checkout-api
spec:
  replicas: 4
  template:
    metadata:
      labels:
        app: checkout-api
    spec:
      containers:
        - name: checkout-api
          image: example/checkout-api:1.0
          env:
            - name: ORDERS_DB_HOST
              value: orders-db
`,
  `
kind: StatefulSet
metadata:
  name: orders-db
spec:
  replicas: 3
  template:
    metadata:
      labels:
        app: orders-db
    spec:
      containers:
        - name: orders-db
          image: postgres:16
`,
  `
kind: Service
metadata:
  name: orders-db
spec:
  selector:
    app: orders-db
`,
].join("\n---\n");

/** Empty. Nothing is offered until the box parses into something. */
export const Empty: Story = {};

/** The other source, whose label, placeholder and accepted file type all change. */
export const OpenTelemetry: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: /opentelemetry/i }));
  },
};

/**
 * The picker under the keyboard, as a tab list. Tab reaches the list once, on the chosen source. An
 * arrow key moves the focus and wraps at the end, and Enter chooses. An arrow alone does not choose,
 * because choosing clears what was typed.
 */
export const KeyboardPicker: Story = {
  play: async ({ canvas, userEvent }) => {
    const kubernetes = canvas.getByRole("tab", { name: /kubernetes/i });
    const otel = canvas.getByRole("tab", { name: /opentelemetry/i });
    const designFile = canvas.getByRole("tab", { name: /design file/i });

    await expect(kubernetes).toHaveAttribute("tabindex", "0");
    await expect(otel).toHaveAttribute("tabindex", "-1");

    kubernetes.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(otel).toHaveFocus();
    await expect(otel).toHaveAttribute("aria-selected", "false");

    await userEvent.keyboard("{Enter}");
    await expect(otel).toHaveAttribute("aria-selected", "true");

    await userEvent.keyboard("{ArrowRight}");
    await expect(designFile).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(kubernetes).toHaveFocus();
  },
};

/**
 * Pasted and previewed, for real — this runs the actual Kubernetes importer.
 *
 * The count excludes the synthesized `client`, which the importer adds
 * so the result is immediately simulable rather than a graph with nothing
 * entering it.
 */
export const Previewed: Story = {
  play: async ({ canvas, userEvent }) => {
    const paste = canvas.getByRole("textbox");
    // `paste` rather than `type`: this is 40 lines of YAML, and typing it
    // keystroke by keystroke takes longer than the test is allowed.
    await userEvent.click(paste);
    await userEvent.paste(MANIFESTS);

    await waitFor(() => {
      // No click: the form reads the box as it settles. `Save and open` is what
      // a read that produced something offers, so it becoming enabled IS the preview.
      expect(canvas.getByRole("button", { name: /save and open/i })).toBeEnabled();
    });
  },
};

/**
 * Something the importer cannot map, beside plenty it can.
 *
 * PARTIAL failure has no error line, and that is the distinction worth keeping:
 * the rest of the manifest imported, so the useful answer is a preview listing
 * what was skipped. A read that maps NOTHING is the other case and says so —
 * see `ReadsIntoNothing`. Neither touches the destructive line reserved for a
 * failed save.
 */
export const PartiallyMapped: Story = {
  play: async ({ canvas, userEvent }) => {
    const paste = canvas.getByRole("textbox");
    await userEvent.click(paste);
    await userEvent.paste(`${MANIFESTS}\n---\nkind: CronJob\nmetadata:\n  name: nightly-report\n`);

    await waitFor(() => {
      expect(canvas.getByRole("button", { name: /save and open/i })).toBeEnabled();
    });
    await expect(canvas.getByText("CronJob/nightly-report")).toBeInTheDocument();
  },
};

/**
 * Saved, asserted against the DISK.
 *
 * **Two stories stood here and covered a Server Action's states** — one holding
 * it pending to catch "Opening…", one asserting the refusal a missing session
 * produced. Phase 35 took the action out: an import writes a repository in this
 * browser, so there is nothing to hold and nothing to refuse. What replaces them
 * is the thing that was never asserted, which is that the design actually
 * arrives somewhere.
 */
export const Opens: Story = {
  args: {
    home: {
      store: { workspaceId: "story-import-opens", addressSegment: "ada" },
      author: { name: "Ada Lovelace", email: "ada@example.com" },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("textbox"));
    await userEvent.paste(MANIFESTS);
    // The read happens on its own, and the button stays disabled until it lands.
    const saveButton = await canvas.findByRole("button", { name: /save and open/i });
    await waitFor(
      () => {
        expect(saveButton).toBeEnabled();
      },
      { timeout: 10000 },
    );
    await userEvent.click(saveButton);

    await waitFor(
      async () => {
        const [found] = await readRepositories("story-import-opens");
        expect(found?.designs).toHaveLength(1);
        expect(found?.origin).toBeUndefined();
      },
      { timeout: 10000 },
    );
  },
};

/**
 * A read that found nothing, which used to be silence.
 *
 * Auto-preview replaced the `Preview` button, and with the button went the only
 * signal that the form had looked at all. Pasting something unusable did
 * nothing whatsoever — no preview, no message — which reads as a broken form
 * rather than as a rejected input.
 *
 * The message does not claim the text was INVALID: neither importer can tell
 * malformed input from well-formed input carrying nothing it recognises, so it
 * says what was found and what the source should look like instead.
 */
export const ReadsIntoNothing: Story = {
  play: async ({ canvas, userEvent }) => {
    const paste = canvas.getByRole("textbox");
    await userEvent.click(paste);
    await userEvent.paste("kind: Deployment\n  indented into nonsense");

    await waitFor(() => {
      expect(canvas.getByText(/nothing in here mapped/i)).toBeInTheDocument();
    });
    expect(canvas.getByRole("button", { name: /save and open/i })).toBeDisabled();
  },
};
