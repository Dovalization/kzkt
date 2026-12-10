import { beforeEach, describe, expect, it, vi } from "vitest";

const signIn = vi.hoisted(() => vi.fn());
vi.mock("@/shared/infra/auth", () => ({ signIn }));

import { signInWithGitHub, signInWithSso } from "@/app/actions";
import { LocalPath } from "@/shared/utils/local-path";

describe("where a sign-in may return to", () => {
  it.each(["/", "/designs/unsaved/brave-otter", "/scenarios/checkout.fan-out?x=1"])(
    "accepts %s, a path on this site",
    (path) => {
      expect(LocalPath.safeParse(path).success).toBe(true);
    },
  );

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "designs", ""])(
    "refuses %s",
    (path) => {
      expect(LocalPath.safeParse(path).success).toBe(false);
    },
  );
});

describe("the sign-in actions", () => {
  beforeEach(() => {
    signIn.mockReset();
  });

  it("returns to the page the visitor started from", async () => {
    await signInWithGitHub("/designs/unsaved/brave-otter");

    expect(signIn).toHaveBeenCalledWith("github", { redirectTo: "/designs/unsaved/brave-otter" });
  });

  it("lands on the start page when the client names another site", async () => {
    await signInWithGitHub("//evil.example");
    await signInWithSso("https://evil.example");

    expect(signIn).toHaveBeenNthCalledWith(1, "github", { redirectTo: "/" });
    expect(signIn).toHaveBeenNthCalledWith(2, "sso", { redirectTo: "/" });
  });
});
