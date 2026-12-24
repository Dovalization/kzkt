import { describe, expect, it } from "vitest";

import * as accountActions from "@/app/actions";
import * as designActions from "@/app/designs/actions";

const ACTIONS_FOR_AN_ACCOUNT = {
  disconnectGitProvider: () => accountActions.disconnectGitProvider("github"),
  fetchPublishTargets: () => designActions.fetchPublishTargets(),
};

const ACTIONS_WITHOUT_AN_ACCOUNT = [
  "signInAsDeveloper",
  "signInWithGitHub",
  "signInWithSso",
  "signOutOfAccount",
];

describe("a Server Action with no session", () => {
  it("is either one that acts for an account or one that signs in or out", () => {
    const exported = [...Object.keys(accountActions), ...Object.keys(designActions)].sort();
    const classified = [
      ...Object.keys(ACTIONS_FOR_AN_ACCOUNT),
      ...ACTIONS_WITHOUT_AN_ACCOUNT,
    ].sort();

    expect(exported).toEqual(classified);
  });

  it.each(Object.entries(ACTIONS_FOR_AN_ACCOUNT))(
    "%s says that nobody is signed in",
    async (_name, call) => {
      const result = await call();

      expect(result.success).toBe(false);
      expect(result.success ? undefined : result.error.code).toBe("signed-out");
    },
  );
});
