import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toDesignDocument } from "kzkt/design/format/document";
import { toDesignText } from "kzkt/design/format/text";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ImportForm, type ImportHome } from "@/components/designs/import-form";
import { SHARED_STORE } from "@/workspace/local-store";
import { initRepository, writeFile } from "@/workspace/storage/working-tree";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const { createDesignWithoutRemoteFrom } = vi.hoisted(() => ({
  createDesignWithoutRemoteFrom: vi
    .fn<
      (workspaceId: string, scratch: unknown) => Promise<{ repositoryId: string; design: string }>
    >()
    .mockResolvedValue({ repositoryId: "local-test", design: "checkout" }),
}));

vi.mock("@/workspace/storage/design-without-remote", () => ({ createDesignWithoutRemoteFrom }));

/** Whose commit the created repository carries — this form makes one now. */
const AUTHOR = { name: "Ada", email: "ada@example.test" };
const WORKSPACE_HOME: ImportHome = {
  store: { workspaceId: "test-workspace", addressSegment: "ada" },
  author: AUTHOR,
};
const VISITOR_HOME: ImportHome = {
  store: SHARED_STORE,
  author: { name: "KZKT user", email: "noreply@kzkt.invalid" },
};

/**
 * The source picker, Phase 10 step 4. `importManifests` and
 * `importTraces` are exhaustively tested on their own — what
 * isn't covered anywhere else is that this form actually switches which one
 * it would call, and doesn't leave stale state from one source lying around
 * once the other is selected.
 */

const textbox = () => screen.getByRole("textbox", { name: /manifest set|trace export/i });

const deployment = (name: string, image: string, env: Record<string, string> = {}) => `
kind: Deployment
metadata:
  name: ${name}
spec:
  template:
    metadata:
      labels:
        app: ${name}
    spec:
      containers:
        - name: ${name}
          image: ${image}
          env: ${JSON.stringify(Object.entries(env).map(([key, value]) => ({ name: key, value })))}
---
kind: Service
metadata:
  name: ${name}
spec:
  selector:
    app: ${name}
`;

/** Two services with a call between them, and a broker that one of them names. */
const GUESSED_MANIFESTS = [
  deployment("frontend", "example/frontend:1", { CHECKOUT_ADDR: "checkout:8080" }),
  deployment("checkout", "example/checkout:1", { KAFKA_ADDR: "kafka:9092" }),
  deployment("kafka", "apache/kafka:4"),
].join("\n---\n");

const tracedResource = (serviceName: string, spans: unknown[]) => ({
  resource: { attributes: [{ key: "service.name", value: { stringValue: serviceName } }] },
  scopeSpans: [{ spans }],
});

const timedSpan = (durationMs: number) => ({
  startTimeUnixNano: "1700000000000000000",
  endTimeUnixNano: String(1_700_000_000_000_000_000n + BigInt(durationMs) * 1_000_000n),
});

/** A service that handles a request, and a service that only waits for a message. */
const TRACE_WITH_A_WAIT = JSON.stringify({
  resourceSpans: [
    tracedResource("cart", [
      { spanId: "serve", name: "GET /cart", kind: "SPAN_KIND_SERVER", ...timedSpan(12) },
    ]),
    tracedResource("accounting", [
      { spanId: "loop", name: "order-consumed", kind: "SPAN_KIND_INTERNAL", ...timedSpan(1042) },
      {
        spanId: "receive",
        parentSpanId: "loop",
        name: "receive orders",
        kind: "SPAN_KIND_CONSUMER",
        attributes: [
          { key: "messaging.system", value: { stringValue: "kafka" } },
          { key: "messaging.destination.name", value: { stringValue: "orders" } },
          { key: "messaging.operation", value: { stringValue: "receive" } },
        ],
        ...timedSpan(91),
      },
    ]),
  ],
});

beforeEach(() => {
  createDesignWithoutRemoteFrom.mockClear();
});

const findEnabledSaveButton = async () => {
  const button = await screen.findByRole("button", { name: /save and open/i });
  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  return button;
};

describe("ImportForm", () => {
  it("defaults to Kubernetes", () => {
    render(<ImportForm home={WORKSPACE_HOME} />);

    expect(screen.getByRole("tab", { name: "Kubernetes" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("Manifest set (YAML)")).toBeInTheDocument();
  });

  it("switches the label and placeholder when OpenTelemetry is selected", async () => {
    render(<ImportForm home={WORKSPACE_HOME} />);

    await userEvent.click(screen.getByRole("tab", { name: "OpenTelemetry trace" }));

    expect(screen.getByRole("tab", { name: "OpenTelemetry trace" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Kubernetes" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(screen.getByText("Trace export (JSON)")).toBeInTheDocument();
  });

  it("clears whatever was typed when the source changes, rather than carrying it over", async () => {
    render(<ImportForm home={WORKSPACE_HOME} />);

    await userEvent.type(textbox(), "kind: Deployment");
    expect(textbox()).toHaveValue("kind: Deployment");

    await userEvent.click(screen.getByRole("tab", { name: "OpenTelemetry trace" }));

    expect(textbox()).toHaveValue("");
  });

  it("does nothing when the already-selected source is clicked again", async () => {
    render(<ImportForm home={WORKSPACE_HOME} />);

    await userEvent.type(textbox(), "kind: Deployment");
    await userEvent.click(screen.getByRole("tab", { name: "Kubernetes" }));

    // Re-selecting the current source is a no-op — it must not clear text
    // the same way an actual switch does.
    expect(textbox()).toHaveValue("kind: Deployment");
  });

  it("keeps Save and open disabled until the input parses into something", () => {
    render(<ImportForm home={WORKSPACE_HOME} />);

    expect(screen.getByRole("button", { name: /save and open/i })).toBeDisabled();
  });

  /**
   * The fact `isWorthShowing` reads.
   *
   * Both importers hand back a canvas with one `client` on it whatever
   * they were given, so "did this find anything" cannot be `nodes.length > 0` —
   * which is what it was, and why unparseable JSON offered to open a design
   * containing one client. If either importer ever stops seeding, this fails
   * here rather than by quietly showing a preview of nothing again.
   */
  it("both importers seed exactly one node and no edges for nothing", async () => {
    const [{ importTraces }, { importManifests }, { buildComponentRegistry }] = await Promise.all([
      import("kzkt/design/otel-import/import-traces"),
      import("kzkt/design/kubernetes-import/import-manifests"),
      import("kzkt/registry/loader"),
    ]);

    const traced = importTraces(() => "id", "", buildComponentRegistry());
    const declared = importManifests(() => "id", "");

    expect(traced.design.nodes).toHaveLength(1);
    expect(traced.design.edges).toHaveLength(0);
    expect(declared.design.nodes).toHaveLength(1);
    expect(declared.design.edges).toHaveLength(0);
  });

  it("says so when a settled input reads into nothing", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("textbox"));
    await user.paste("kind: Deployment\n  this is not");

    await waitFor(() => {
      expect(screen.getByText(/nothing in here mapped/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /save and open/i })).toBeDisabled();
  });

  it("says how many values a manifest import assumed, by what each one is (ADR-040)", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("textbox"));
    await user.paste(GUESSED_MANIFESTS);

    const guesses = await screen.findByRole("list", { name: /the import filled/i });
    expect(guesses).toHaveTextContent("the component of 2 nodes");
    expect(guesses).toHaveTextContent("the mode of 1 edge");
    expect(guesses).toHaveTextContent("the direction of 1 edge");
    expect(guesses).toHaveTextContent("the front door of the client: frontend");
    expect(guesses).toHaveTextContent(/the rate: \d+ rps/);
  });

  it("lists each object that the import did not place, under the reason (A51, O1.4)", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("textbox"));
    await user.paste(
      [
        GUESSED_MANIFESTS,
        "kind: ConfigMap\nmetadata:\n  name: grafana-alerting\n",
        "kind: ServiceAccount\nmetadata:\n  name: example\n",
        "kind: DaemonSet\nmetadata:\n  name: otel-collector\n",
      ].join("\n---\n"),
    );

    await screen.findByText("The import did not place these on the board:");
    const unreadKinds = screen.getByRole("list", { name: /does not read these/i });
    expect(unreadKinds).toHaveTextContent("ConfigMap/grafana-alerting");
    expect(unreadKinds).toHaveTextContent("ServiceAccount/example");
    expect(unreadKinds).not.toHaveTextContent("DaemonSet");

    const daemonSets = screen.getByRole("list", { name: /each node of the cluster/i });
    expect(daemonSets).toHaveTextContent("DaemonSet/otel-collector");
  });

  it("draws a name for a visitor's manifest set in the shared store, and titles it by the name", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={VISITOR_HOME} />);

    await user.click(screen.getByRole("textbox"));
    await user.paste(GUESSED_MANIFESTS);
    await user.click(await findEnabledSaveButton());

    await waitFor(() => {
      expect(createDesignWithoutRemoteFrom).toHaveBeenCalledTimes(1);
    });
    const [workspaceId, scratch] = createDesignWithoutRemoteFrom.mock.calls[0] ?? [];
    expect(workspaceId).toBe(SHARED_STORE.workspaceId);
    expect((scratch as { design: Design }).design.title).toMatch(/^[A-Z][a-z]+ [a-z]+$/);
  });

  it("says nothing about objects left out when the import placed each one", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("textbox"));
    await user.paste(GUESSED_MANIFESTS);

    await findEnabledSaveButton();
    expect(screen.queryByText("The import did not place these on the board:")).toBeNull();
  });

  it("says why a service of a trace has no measured service time (A56, O1.4)", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("tab", { name: "OpenTelemetry trace" }));
    await user.click(screen.getByRole("textbox"));
    await user.paste(TRACE_WITH_A_WAIT);

    await screen.findByText("The import took no service time from these:");
    expect(screen.getByRole("list", { name: /wait for a message/i })).toHaveTextContent(
      "accounting",
    );
    expect(screen.queryByText("The import did not place these on the board:")).toBeNull();
  });

  it("names the operation that sets the p99 of a service of a trace (A56)", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("tab", { name: "OpenTelemetry trace" }));
    await user.click(screen.getByRole("textbox"));
    await user.paste(TRACE_WITH_A_WAIT);

    expect(await screen.findByText(/p99 from GET \/cart/)).toBeInTheDocument();
    // The figure that the node carries, not a figure that a formatter rounded to zero.
    expect(screen.getByText("measured 12/12ms")).toBeInTheDocument();
  });

  it("states the rate that the spans show, with the count and the time under it (A59)", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("tab", { name: "OpenTelemetry trace" }));
    await user.click(screen.getByRole("textbox"));
    await user.paste(TRACE_WITH_A_WAIT);

    expect(
      await screen.findByText(/The rate is 0\.96 rps: 1 request entered cart in 1\.04 s\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/only a sample of the traffic/)).toBeInTheDocument();
  });

  it("saves the rate of a trace as measured, and not the default rate (A59)", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("tab", { name: "OpenTelemetry trace" }));
    await user.click(screen.getByRole("textbox"));
    await user.paste(TRACE_WITH_A_WAIT);
    await user.click(await findEnabledSaveButton());

    await waitFor(() => {
      expect(createDesignWithoutRemoteFrom).toHaveBeenCalled();
    });
    const saved = createDesignWithoutRemoteFrom.mock.lastCall?.[1] as { workload: WorkloadInput };
    expect(saved.workload.rps).toBe(0.96);
    expect(saved.workload.provenance).toEqual({ rps: { source: "measured" } });
    createDesignWithoutRemoteFrom.mockClear();
  });

  it("says nothing about a measured rate for a manifest, which states none", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("textbox"));
    await user.paste(GUESSED_MANIFESTS);

    await findEnabledSaveButton();
    expect(screen.queryByText(/^The rate is/)).toBeNull();
  });

  it("saves the rate that the manifest import assumed, with its mark (A50)", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

    await user.click(screen.getByRole("textbox"));
    await user.paste(GUESSED_MANIFESTS);
    await user.click(await findEnabledSaveButton());

    await waitFor(() => {
      expect(createDesignWithoutRemoteFrom).toHaveBeenCalled();
    });
    const saved = createDesignWithoutRemoteFrom.mock.lastCall?.[1] as { workload: WorkloadInput };
    expect(saved.workload.provenance).toEqual({ rps: { source: "assumed" } });
    createDesignWithoutRemoteFrom.mockClear();
  });

  it("says why the design could not be created, and keeps what was imported", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    createDesignWithoutRemoteFrom.mockRejectedValueOnce(
      new DOMException("No space for it.", "QuotaExceededError"),
    );
    render(<ImportForm home={WORKSPACE_HOME} />);
    await userEvent.click(textbox());
    await userEvent.paste(GUESSED_MANIFESTS);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save and open" })).toBeEnabled();
    });

    await userEvent.click(screen.getByRole("button", { name: "Save and open" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not create the designThis browser has no space left.",
    );
    expect(textbox()).toHaveValue(GUESSED_MANIFESTS);
    expect(screen.getByRole("button", { name: "Save and open" })).toBeEnabled();
  });

  it("keeps quiet about an empty box, which nobody has failed at yet", async () => {
    const user = userEvent.setup();
    render(<ImportForm home={WORKSPACE_HOME} />);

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

  describe("a design file", () => {
    const checkout: Design = {
      title: "Checkout",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 2 },
      ],
      edges: [
        { id: "call", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
      ],
      layout: { client: { x: 0, y: 0 }, api: { x: 240, y: 0 } },
    };
    const peak: WorkloadInput = {
      rps: 1234,
      requestClasses: [
        { id: "reads", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
      ],
    };
    const checkoutText = toDesignText(toDesignDocument(checkout, peak));

    const pasteDesignFile = async (text: string, home: ImportHome = WORKSPACE_HOME) => {
      const user = userEvent.setup();
      render(<ImportForm home={home} />);
      await user.click(screen.getByRole("tab", { name: "Design file" }));
      await user.click(screen.getByRole("textbox", { name: /design file/i }));
      await user.paste(text);
      return user;
    };

    describe("for a visitor", () => {
      it("is kept in the shared store under its own title", async () => {
        const user = await pasteDesignFile(checkoutText, VISITOR_HOME);
        await user.click(await findEnabledSaveButton());

        await waitFor(() => {
          expect(createDesignWithoutRemoteFrom).toHaveBeenCalledWith(
            SHARED_STORE.workspaceId,
            expect.objectContaining({ design: expect.objectContaining({ title: "Checkout" }) }),
          );
        });
      });

      it("takes a number when the store already has a design of that name", async () => {
        const store = { workspaceId: "import-visitor-taken", addressSegment: "public" };
        await initRepository(store.workspaceId, "local-held");
        await writeFile(store.workspaceId, "local-held", "checkout.design.yaml", checkoutText);

        const user = await pasteDesignFile(checkoutText, { store, author: VISITOR_HOME.author });
        await user.click(await findEnabledSaveButton());

        await waitFor(() => {
          expect(createDesignWithoutRemoteFrom).toHaveBeenCalledWith(
            store.workspaceId,
            expect.objectContaining({ design: expect.objectContaining({ title: "Checkout 2" }) }),
          );
        });
      });
    });

    it("previews the services in it", async () => {
      await pasteDesignFile(checkoutText);

      await waitFor(() => {
        expect(screen.getByText("1 node")).toBeInTheDocument();
      });
      expect(screen.getByText("1 edge")).toBeInTheDocument();
    });

    it("says nothing about guesses, because the file holds none", async () => {
      await pasteDesignFile(checkoutText);

      await findEnabledSaveButton();
      expect(screen.queryByRole("list", { name: /the import filled/i })).toBeNull();
    });

    it("says why a file that is not a design cannot be read", async () => {
      await pasteDesignFile("title: Checkout\nnodes: {}\n");

      await waitFor(() => {
        expect(screen.getByText(/schema — missing/)).toBeInTheDocument();
      });
      expect(screen.getByRole("button", { name: /save and open/i })).toBeDisabled();
    });

    it("keeps the workload that the file carries", async () => {
      const user = await pasteDesignFile(checkoutText);

      await user.click(await findEnabledSaveButton());

      await waitFor(() => {
        expect(createDesignWithoutRemoteFrom).toHaveBeenCalledTimes(1);
      });
      expect(createDesignWithoutRemoteFrom).toHaveBeenCalledWith(
        "test-workspace",
        expect.objectContaining({ workload: expect.objectContaining({ rps: 1234 }) }),
      );
    });
  });
});
