import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { initialSnapshot } from "@/components/canvas/repository-snapshot";

import type { BoundRepository } from "@/components/canvas/design-provider";

const bound: { repository: BoundRepository | null } = { repository: null };

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  usePathname: () => "/designs/local/public/checkout",
}));

vi.mock("@/components/canvas/design-provider", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRepositoryBinding: () => bound.repository,
}));

import { GitControls } from "@/components/canvas/git-controls";

/** A bound repository with nothing pending, which is all the item reads before a press. */
const toCleanRepository = (hasRemote: boolean): BoundRepository =>
  ({
    snapshot: initialSnapshot("", "main", hasRemote),
    home: { repositoryId: "checkout", workspaceId: "~shared", designPath: "checkout.design.yaml" },
  }) as unknown as BoundRepository;

describe("the git item, with nothing pending", () => {
  it("says Saved for a repository with no remote, because nothing was pushed", () => {
    bound.repository = toCleanRepository(false);
    render(<GitControls />);

    expect(screen.getByRole("button", { name: "Saved — main" })).toBeInTheDocument();
  });

  it("says Pushed for a repository with a remote", () => {
    bound.repository = toCleanRepository(true);
    render(<GitControls />);

    expect(screen.getByRole("button", { name: "Pushed — main" })).toBeInTheDocument();
  });
});
