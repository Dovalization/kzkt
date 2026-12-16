import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type * as Navigation from "next/navigation";

const { requestReloadForUpdate } = vi.hoisted(() => ({
  requestReloadForUpdate: vi.fn(() => Promise.resolve(true)),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof Navigation>()),
  usePathname: () => "/designs/local/public/checkout",
  useRouter: () => ({ back: vi.fn() }),
}));
vi.mock("@/shared/infra/app-update", () => ({ requestReloadForUpdate }));

import ErrorPage from "@/app/error";

const retry = () => {};

describe("the error page", () => {
  it("says that KZKT was updated when a Server Action is from an earlier deployment, and reloads", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new UnrecognizedActionError('Server Action "0081" was not found on the server.');
    render(<ErrorPage error={error} unstable_retry={retry} reset={retry} />);

    expect(screen.getByRole("heading", { name: "KZKT was updated" })).toBeTruthy();
    expect(
      screen.getByText(/updated while this page was open\. Reload to continue\./),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reload the page" })).toBeTruthy();
    expect(screen.queryByText(/last value you changed/)).toBeNull();
    expect(screen.queryByText(/was not found on the server/)).toBeNull();
    expect(requestReloadForUpdate).toHaveBeenCalledTimes(1);
  });

  it("keeps its general copy for any other error, and does not reload", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    requestReloadForUpdate.mockClear();
    render(<ErrorPage error={new Error("boom")} unstable_retry={retry} reset={retry} />);

    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeTruthy();
    expect(screen.getByText(/last value you changed/)).toBeTruthy();
    expect(requestReloadForUpdate).not.toHaveBeenCalled();
  });
});
