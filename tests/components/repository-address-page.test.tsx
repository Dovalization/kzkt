import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ReactElement } from "react";

/** The page of an address that this person cannot open now. */

const reached = vi.hoisted(() => ({ answer: {} as object }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
  usePathname: () => "/designs/github.com/acme/designs",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/designs/session-store", () => ({
  requireAccountStore: () =>
    Promise.resolve({
      store: { workspaceId: "ada", addressSegment: "ada" },
      author: { name: "Ada", email: "ada@example.com" },
    }),
}));
vi.mock("@/app/designs/[...address]/reach", () => ({
  findReachedRepository: () => Promise.resolve(reached.answer),
  isUnreachable: () => true,
}));
vi.mock("@/components/auth/account-panel", () => ({ AccountPanel: () => null }));
vi.mock("@/components/workspace/unpushed-commits", () => ({
  UnpushedCommits: ({ workspaceId, origin }: { workspaceId: string; origin: object }) => (
    <p>{`commits of ${workspaceId} in ${JSON.stringify(origin)}`}</p>
  ),
}));

import DesignAddressPage from "@/app/designs/[...address]/page";

interface AsyncElement extends ReactElement<{ children?: AsyncElement }> {
  type: (props: object) => Promise<ReactElement>;
}

/** Renders what stands behind the skeleton, which a server waits for and a browser cannot. */
const openAddress = async (address: string[]) => {
  const page = (await DesignAddressPage({ params: Promise.resolve({ address }) })) as AsyncElement;
  const findView = (element: AsyncElement): AsyncElement =>
    element.props.children === undefined ? element : findView(element.props.children);
  const view = findView(page);
  render(await view.type(view.props));
};

const COMMITS =
  'commits of ada in {"gitProvider":"github","host":"github.com","projectPath":"acme/designs"}';
const ADDRESSES = [
  ["a repository", ["github.com", "acme", "designs"]],
  ["a design", ["github.com", "acme", "designs", "-", "checkout"]],
] as const;

beforeEach(() => {
  reached.answer = {};
});

describe.each(ADDRESSES)("%s that this person has no access to", (_name, address) => {
  it("names the commits that are only here, where it left the list of the connection", async () => {
    reached.answer = { reason: "not-listed", gitProvider: "github", canChooseRepositories: true };
    await openAddress([...address]);
    expect(screen.getByRole("heading", { name: "No access to this repository" })).toBeVisible();
    expect(screen.getByText(COMMITS)).toBeVisible();
  });

  it("names them where nothing is connected", async () => {
    reached.answer = { reason: "not-connected", gitProvider: "github" };
    await openAddress([...address]);
    expect(screen.getByText(COMMITS)).toBeVisible();
  });
});
