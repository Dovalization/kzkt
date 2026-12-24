import { beforeEach, describe, expect, it, vi } from "vitest";

/** Where each way to sign in goes afterwards: to a page of this site, whatever it was handed. */

const signIn = vi.hoisted(() => vi.fn<(provider: string, options: unknown) => Promise<void>>());
vi.mock("@/shared/infra/auth", () => ({
  auth: vi.fn(),
  signIn,
  signOut: vi.fn(),
  unstable_update: vi.fn(),
}));

import { signInAsDeveloper, signInWithGitHub, signInWithSso } from "@/app/actions";

const buildForm = (): FormData => {
  const form = new FormData();
  form.set("email", "ada@example.test");
  return form;
};

const WAYS: [string, (redirectTo: string) => Promise<unknown>][] = [
  ["GitHub", signInWithGitHub],
  ["single sign-on", signInWithSso],
  ["the developer sign-in", (redirectTo) => signInAsDeveloper(redirectTo, null, buildForm())],
];

describe.each(WAYS)("a sign-in with %s", (_name, signInTo) => {
  beforeEach(() => {
    signIn.mockReset();
  });

  it("goes back to the page that it came from, with its query", async () => {
    await signInTo("/designs/local/ada?branch=feat%2Fx");
    expect(signIn.mock.lastCall?.[1]).toMatchObject({
      redirectTo: "/designs/local/ada?branch=feat%2Fx",
    });
  });

  it.each(["https://example.test/", "//example.test", "/\\example.test", "javascript:void 0", ""])(
    "goes to the start page and not to %s",
    async (address) => {
      await signInTo(address);
      expect(signIn.mock.lastCall?.[1]).toMatchObject({ redirectTo: "/" });
    },
  );
});
