import { isValidElement } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContinuePanel } from "@/components/menu/continue-panel";
import { StartPage } from "@/components/menu/start-page";
import { SHARED_STORE } from "@/workspace/local-store";

import type { ReactNode } from "react";

type AuthedSession = { user: { id: string }; login?: string } | null;

const auth = vi.hoisted(() => vi.fn<() => Promise<AuthedSession>>());
const redirect = vi.hoisted(() =>
  vi.fn((destination: string) => {
    throw new Error(`redirect to ${destination}`);
  }),
);
vi.mock("@/shared/infra/auth", () => ({ auth }));
vi.mock("next/navigation", () => ({ redirect, notFound: vi.fn() }));
vi.mock("@/shared/infra/env", () => ({ env: { VERCEL_GIT_COMMIT_SHA: undefined } }));

/** The first element of a rendered tree whose type is `type`. */
const findElement = (node: ReactNode, type: unknown): ReactNode => {
  if (!isValidElement<{ children?: ReactNode }>(node)) return undefined;
  if (node.type === type) return node;

  const children = node.props.children;
  const list = Array.isArray(children) ? (children as ReactNode[]) : [children];
  return list.map((child) => findElement(child, type)).find((found) => found !== undefined);
};

const readContinueProps = async () => {
  const { default: MenuPage } = await import("@/app/home/page");
  const page = await MenuPage();
  if (!isValidElement<Parameters<typeof StartPage>[0]>(page)) {
    throw new Error("The menu is not the start page.");
  }
  const panel = findElement(StartPage(page.props), ContinuePanel);
  if (!isValidElement<{ stores: unknown; allDesignsHref: string }>(panel)) {
    throw new Error("The menu has no Continue panel.");
  }
  return panel.props;
};

beforeEach(() => {
  auth.mockReset();
  redirect.mockClear();
});

describe("the menu for a session with no login", () => {
  it("opens, and Continue reads the shared store only, with no redirect", async () => {
    auth.mockResolvedValue({ user: { id: "1001" } });

    const { stores, allDesignsHref } = await readContinueProps();

    expect(stores).toEqual([SHARED_STORE]);
    expect(allDesignsHref).toBe("/designs/local/public");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("reads the account's store and the shared store for a session with a login", async () => {
    auth.mockResolvedValue({ user: { id: "1001" }, login: "ada" });

    const { stores, allDesignsHref } = await readContinueProps();

    expect(stores).toEqual([expect.objectContaining({ addressSegment: "ada" }), SHARED_STORE]);
    expect(allDesignsHref).toBe("/designs");
  });

  it("still sends the designs page to sign in, where a store with no address cannot open", async () => {
    auth.mockResolvedValue({ user: { id: "1001" } });
    const { requireSessionStore } = await import("@/app/designs/session-store");

    await expect(requireSessionStore()).rejects.toThrow("redirect to /sign-in");
  });
});
