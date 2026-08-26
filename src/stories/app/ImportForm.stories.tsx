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
    workspaceId: "story-import",
    author: { name: "Ada Lovelace", email: "ada@example.com" },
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
 * Lifted from `tests/kubernetes-import-manifests.test.ts` rather than written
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

/** Empty. Preview is flat until there is something to read. */
export const Empty: Story = {};

/** The other source, whose label, placeholder and accepted file type all change. */
export const OpenTelemetry: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("radio", { name: /opentelemetry/i }));
  },
};

/**
 * The picker under the keyboard, which is what `role="radio"` promises.
 *
 * Tab reaches the group once and lands on the chosen option, then an arrow key
 * moves within it and selects as it goes. Before the roving tabindex this was
 * two tab stops and no arrow keys at all — a group that announced itself as a
 * radio group and then behaved like two buttons.
 */
export const KeyboardPicker: Story = {
  play: async ({ canvas, userEvent }) => {
    const kubernetes = canvas.getByRole("radio", { name: /kubernetes/i });
    const otel = canvas.getByRole("radio", { name: /opentelemetry/i });

    // Only the selected one is in the tab order; the other is reachable by arrow.
    await expect(kubernetes).toHaveAttribute("tabindex", "0");
    await expect(otel).toHaveAttribute("tabindex", "-1");

    kubernetes.focus();
    await userEvent.keyboard("{ArrowRight}");

    await expect(otel).toHaveFocus();
    await expect(otel).toBeChecked();

    // And it wraps, which is what stops the last option being a dead end.
    await userEvent.keyboard("{ArrowRight}");
    await expect(kubernetes).toHaveFocus();
    await expect(kubernetes).toBeChecked();
  },
};

/**
 * Pasted and previewed, for real — this runs the actual Kubernetes importer.
 *
 * The count excludes the synthesized `traffic.client`, which the importer adds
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
    await userEvent.click(canvas.getByRole("button", { name: /^preview$/i }));

    await waitFor(() => {
      // The preview replaces the button, so its absence is the signal — and a
      // parse that silently produced nothing would leave the button in place.
      expect(canvas.queryByRole("button", { name: /^preview$/i })).toBeNull();
    });
  },
};

/**
 * Something the importer cannot map.
 *
 * A parse failure does NOT set the error line — that is reserved for a failed
 * save. Unmappable input produces a preview that lists what it skipped, which
 * is the more useful answer: the rest of the manifest still imported.
 */
export const PartiallyMapped: Story = {
  play: async ({ canvas, userEvent }) => {
    const paste = canvas.getByRole("textbox");
    await userEvent.click(paste);
    await userEvent.paste(`${MANIFESTS}\n---\nkind: CronJob\nmetadata:\n  name: nightly-report\n`);
    await userEvent.click(canvas.getByRole("button", { name: /^preview$/i }));

    await waitFor(() => {
      expect(canvas.queryByRole("button", { name: /^preview$/i })).toBeNull();
    });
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
  args: { workspaceId: "story-import-opens" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("textbox"));
    await userEvent.paste(MANIFESTS);
    await userEvent.click(canvas.getByRole("button", { name: /^preview$/i }));
    await userEvent.click(
      await canvas.findByRole("button", { name: /save and open/i }, { timeout: 10000 }),
    );

    await waitFor(
      async () => {
        const [found] = await readRepositories("story-import-opens");
        expect(found?.designs).toHaveLength(1);
        expect(found?.repository.remote).toBeUndefined();
      },
      { timeout: 10000 },
    );
  },
};
