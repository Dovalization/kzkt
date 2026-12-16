import { describe, expect, it } from "vitest";

import { toCommitAuthor } from "@/workspace/commit-author";

const gitHubSignIn = { id: "4211337", name: "Ada Lovelace", gitHubLogin: "Ada-Lovelace" };

describe("the author of a commit from the board", () => {
  it("names the GitHub noreply address of the account when GitHub withholds the email", () => {
    expect(toCommitAuthor(gitHubSignIn)).toEqual({
      name: "Ada Lovelace",
      email: "4211337+Ada-Lovelace@users.noreply.github.com",
    });
  });

  it("keeps an email that the Git provider gives", () => {
    expect(toCommitAuthor({ ...gitHubSignIn, email: "ada@example.com" }).email).toBe(
      "ada@example.com",
    );
  });

  // GitLab is no sign-in provider, and a self-managed GitLab sets its own noreply hostname.
  it("keeps the .invalid address for a sign-in that is not GitHub, as with a GitLab connection", () => {
    expect(toCommitAuthor({ id: "sso|ada", name: "Ada Lovelace" }).email).toBe(
      "noreply@kzkt.invalid",
    );
  });

  it("keeps the .invalid address when the login or the account id is missing or malformed", () => {
    expect(toCommitAuthor({ id: "4211337", name: "Ada" }).email).toBe("noreply@kzkt.invalid");
    expect(toCommitAuthor({ gitHubLogin: "Ada-Lovelace" }).email).toBe("noreply@kzkt.invalid");
    expect(toCommitAuthor({ ...gitHubSignIn, id: "ada" }).email).toBe("noreply@kzkt.invalid");
    expect(toCommitAuthor({ ...gitHubSignIn, gitHubLogin: "ada@x" }).email).toBe(
      "noreply@kzkt.invalid",
    );
  });

  it("names a visitor KZKT user, at the .invalid address", () => {
    expect(toCommitAuthor({})).toEqual({ name: "KZKT user", email: "noreply@kzkt.invalid" });
  });
});
