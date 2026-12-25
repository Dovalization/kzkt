import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What the sign-in page says after GitHub refused a sign-in, or the person cancelled it there. */

const kept = { address: undefined as string | undefined };

vi.mock("@/shared/infra/auth", () => ({ signIn: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === "authjs.callback-url" && kept.address ? { value: kept.address } : undefined,
    }),
}));
// The form shows where it would go, which a bound Server Action does not.
vi.mock("@/components/auth/dev-sign-in-form", () => ({
  DevSignInForm: ({ redirectTo }: { redirectTo: string }) => <output>{redirectTo}</output>,
}));

const renderSignIn = async (searchParams: Record<string, string>) => {
  const { default: SignInPage } = await import("@/app/sign-in/page");
  render(await SignInPage({ searchParams: Promise.resolve(searchParams) }));
};
const SENTENCE = "GitHub did not sign you in. Nothing changed.";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("AUTH_SECRET", "a-secret-long-enough-to-be-a-real-one-0123456789");
  kept.address = undefined;
  vi.stubEnv("DEV_SIGN_IN", "1");
  vi.stubEnv("AUTH_GITHUB_ID", "client");
  vi.stubEnv("AUTH_GITHUB_SECRET", "client-value");
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("the sign-in page", () => {
  const readDestination = () => screen.getByRole("status").textContent;

  it("still goes to the page that the person wanted, after a refused sign-in", async () => {
    kept.address = "http://localhost:3000/designs/github.com/acme/designs/-/x?branch=feat%2Fx";
    await renderSignIn({ error: "OAuthCallbackError" });

    expect(readDestination()).toBe("/designs/github.com/acme/designs/-/x?branch=feat%2Fx");
  });

  it("does not follow the address of an earlier sign-in on a plain visit", async () => {
    kept.address = "http://localhost:3000/connections";
    await renderSignIn({});

    expect(readDestination()).toBe("/home");
  });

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
