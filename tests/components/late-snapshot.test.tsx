import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));

/*
 * The binding is replaced so the test holds the callback the provider gives it.
 * A write the real binding queued before the provider unmounted reports through
 * that callback when it settles, and nothing stops it.
 */
const reports = vi.hoisted(() => ({
  sent: [] as ((snapshot: unknown) => void)[],
}));
vi.mock("@/components/canvas/repository-binding", async (importOriginal) => {
  const actual = await importOriginal<object>();
  return {
    ...actual,
    bindRepository: (_store: unknown, _home: unknown, report: (snapshot: unknown) => void) => {
      reports.sent.push(report);
      return new Proxy(
        { ready: Promise.resolve(), stop: () => undefined, drain: async () => undefined },
        { get: (target, key) => (key in target ? target[key as keyof typeof target] : vi.fn()) },
      );
    },
  };
});

import { buildSeedDesign } from "kzkt/design/new-design";
import { buildDefaultWorkload } from "kzkt/simulation/workload";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { initialSnapshot } from "@/components/canvas/repository-snapshot";

import type { RepositoryHome } from "@/app/scenes";

const mountDesign = () => {
  const design = { ...buildSeedDesign(() => crypto.randomUUID()), title: "Checkout" };
  const workload = buildDefaultWorkload(design.nodes[0]?.id ?? "");
  const home: RepositoryHome = {
    repositoryId: "local-home",
    workspaceId: "late-snapshot",
    designPath: "checkout.design.yaml",
    author: { name: "Ada", email: "ada@example.com" },
  };
  return render(
    <CanvasProviders
      scene={{ name: "design", design: { id: "local-home", design, workload, repository: home } }}
      readOnly={false}
    >
      {null}
    </CanvasProviders>,
  );
};

beforeEach(() => {
  reports.sent.length = 0;
  vi.clearAllMocks();
});

describe("a snapshot that lands after the provider let go of its binding", () => {
  it("is ignored, so a branch that moved does not refresh a page that is gone", async () => {
    const view = mountDesign();
    await waitFor(() => {
      expect(reports.sent).toHaveLength(1);
    });
    const [report] = reports.sent;
    view.unmount();

    report?.({ ...initialSnapshot("", "main"), state: "behind" });

    expect(router.refresh).not.toHaveBeenCalled();
  });
});
