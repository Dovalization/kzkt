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
  useRouter: () => ({ push: vi.fn() }),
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
  UnpushedCommits: (props: { workspaceId: string; origin: object; designPath?: string }) => (
    <p>{`work of ${props.workspaceId} on ${props.designPath ?? "every design"} in ${JSON.stringify(props.origin)}`}</p>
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

const ORIGIN = '{"gitProvider":"github","host":"github.com","projectPath":"acme/designs"}';
const ADDRESSES = [
  ["a repository", ["github.com", "acme", "designs"], "every design"],
  ["a design", ["github.com", "acme", "designs", "-", "checkout"], "checkout.design.yaml"],
] as const;

beforeEach(() => {
  reached.answer = {};
});

describe.each(ADDRESSES)("%s that this person has no access to", (_name, address, subject) => {
  const work = `work of ada on ${subject} in ${ORIGIN}`;

  it.each([
    ["Add repositories", true],
    ["No access to this repository", false],
  ])("names the work that is only here, under %s", async (title, canChooseRepositories) => {
    reached.answer = { reason: "not-listed", gitProvider: "github", canChooseRepositories };
    await openAddress([...address]);
    expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(screen.getByText(work)).toBeVisible();
  });

  it.each([
    ["nothing is connected", "not-connected"],
    ["the connection has expired", "refused"],
    ["the Git provider does not answer", "no-answer"],
  ])("names it where %s", async (_when, reason) => {
    reached.answer = { reason, gitProvider: "github" };
    await openAddress([...address]);
    expect(screen.getByText(work)).toBeVisible();
  });
});
