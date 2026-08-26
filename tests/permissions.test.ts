import { describe, expect, it } from "vitest";

import {
  type CollaboratorGrant,
  type DesignAccessRecord,
  designRole,
} from "@/storage/design/permissions";

const privateDesign: DesignAccessRecord = {
  userId: "alice",
  visibility: "private",
  publicRole: null,
};

const publicViewerDesign: DesignAccessRecord = {
  userId: "alice",
  visibility: "public",
  publicRole: "viewer",
};

const publicEditorDesign: DesignAccessRecord = {
  userId: "alice",
  visibility: "public",
  publicRole: "editor",
};

describe("designRole", () => {
  it("is the owner regardless of visibility", () => {
    expect(designRole("alice", privateDesign, [])).toBe("owner");
    expect(designRole("alice", publicEditorDesign, [])).toBe("owner");
  });

  it("uses an invited collaborator's own role", () => {
    const collaborators: CollaboratorGrant[] = [{ userId: "bob", role: "viewer" }];
    expect(designRole("bob", privateDesign, collaborators)).toBe("viewer");

    const asEditor: CollaboratorGrant[] = [{ userId: "bob", role: "editor" }];
    expect(designRole("bob", privateDesign, asEditor)).toBe("editor");
  });

  it("has no access to a private design without an invitation", () => {
    expect(designRole("bob", privateDesign, [])).toBeNull();
    expect(designRole(null, privateDesign, [])).toBeNull();
  });

  it("falls back to the public ceiling for an uninvited caller", () => {
    expect(designRole("bob", publicViewerDesign, [])).toBe("viewer");
    expect(designRole("bob", publicEditorDesign, [])).toBe("editor");
  });

  it("grants the public ceiling even to a caller with no account", () => {
    expect(designRole(null, publicViewerDesign, [])).toBe("viewer");
  });

  it("prefers an explicit invitation over the public ceiling", () => {
    const collaborators: CollaboratorGrant[] = [{ userId: "bob", role: "editor" }];
    // Bob's own grant is "editor", stronger than the link's "viewer" ceiling.
    expect(designRole("bob", publicViewerDesign, collaborators)).toBe("editor");
  });

  it("treats a public visibility with no publicRole as not actually public", () => {
    // Schema-legal but shouldn't occur outside a bug: `visibility: "public"`
    // with `publicRole: null`. Matches the doc comment on `DesignVisibility` —
    // `publicRole` is "meaningless" when visibility isn't public, and the
    // reverse gap (public with no role set) should fail closed, not open.
    const misconfigured: DesignAccessRecord = {
      userId: "alice",
      visibility: "public",
      publicRole: null,
    };
    expect(designRole("bob", misconfigured, [])).toBeNull();
  });
});
