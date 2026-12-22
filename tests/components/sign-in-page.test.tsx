import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What the sign-in page says after GitHub refused a sign-in, or the person cancelled it there. */

vi.mock("@/shared/infra/auth", () => ({ signIn: vi.fn() }));

const renderSignIn = async (searchParams: Record<string, string>) => {
  const { default: SignInPage } = await import("@/app/sign-in/page");
  render(await SignInPage({ searchParams: Promise.resolve(searchParams) }));
};
const SENTENCE = "GitHub did not sign you in. Nothing changed.";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("AUTH_SECRET", "a-secret-long-enough-to-be-a-real-one-0123456789");
  vi.stubEnv("AUTH_GITHUB_ID", "client");
  vi.stubEnv("AUTH_GITHUB_SECRET", "client-value");
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("the sign-in page", () => {
  it("says that GitHub did not sign the person in", async () => {
    await renderSignIn({ error: "OAuthCallbackError" });
    expect(screen.getByRole("alert").textContent).toBe(SENTENCE);
  });

  it("says nothing on a first visit, or for an error that is not GitHub's answer", async () => {
    await renderSignIn({});
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();

    await renderSignIn({ error: "MissingCSRF" });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
