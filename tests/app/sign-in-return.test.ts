import { beforeEach, describe, expect, it, vi } from "vitest";

const signIn = vi.hoisted(() => vi.fn());
vi.mock("@/shared/infra/auth", () => ({ signIn }));

import { signInWithGitHub, signInWithSso } from "@/app/actions";
import { SignInReturn } from "@/git-provider/connect-return";
import { LocalPath } from "@/shared/utils/local-path";

describe("where a sign-in may return to", () => {
  it.each([
    "/",
    "/designs/unsaved/a-b",
    "/designs/unsaved/brave-otter",
    "/scenarios/checkout.fan-out?x=1",
  ])("accepts %s, a path on this site", (path) => {
    expect(LocalPath.safeParse(path).success).toBe(true);
  });

  it.each([
    ["a full URL", "https://evil.example"],
    ["a protocol-relative URL", "//evil.example"],
    ["a backslash, which a browser reads as a slash", "/\\evil.example"],
    ["an encoded backslash", "/%5Cevil.example"],
    ["encoded slashes", "/%2F%2Fevil.example"],
    ["a script URL", "javascript:alert(1)"],
    ["a tab, which a browser strips", "/\t/evil.example"],
    ["a line break, which a browser strips", "/\n/evil.example"],
    ["a relative path", "designs"],
    ["an empty value", ""],
  ])("refuses %s", (_, path) => {
    expect(LocalPath.safeParse(path).success).toBe(false);
    expect(SignInReturn.safeParse(path).success).toBe(false);
  });
});

describe("the sign-in actions", () => {
  beforeEach(() => {
    signIn.mockReset();
  });

  it("returns to the page the visitor started from", async () => {
    await signInWithGitHub("/designs/unsaved/brave-otter");

    expect(signIn).toHaveBeenCalledWith("github", { redirectTo: "/designs/unsaved/brave-otter" });
  });

  it("keeps the branch of a design, which has an encoded slash in its query", async () => {
    await signInWithGitHub("/designs/github.com/acme/designs/-/x?branch=feat%2Fx");

    expect(signIn).toHaveBeenCalledWith("github", {
      redirectTo: "/designs/github.com/acme/designs/-/x?branch=feat%2Fx",
    });
  });

  it("lands on the menu when the client names another site", async () => {
    await signInWithGitHub("//evil.example");
    await signInWithSso("https://evil.example");

    expect(signIn).toHaveBeenNthCalledWith(1, "github", { redirectTo: "/home" });
    expect(signIn).toHaveBeenNthCalledWith(2, "sso", { redirectTo: "/home" });
  });
});
