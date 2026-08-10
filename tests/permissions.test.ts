import { describe, expect, it } from "vitest";

import {
  type CollaboratorGrant,
  type DesignAccessRecord,
  designRoleFor,
} from "@/design/storage/permissions";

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

describe("designRoleFor", () => {
  it("is the owner regardless of visibility", () => {
    expect(designRoleFor("alice", privateDesign, [])).toBe("owner");
    expect(designRoleFor("alice", publicEditorDesign, [])).toBe("owner");
  });

  it("uses an invited collaborator's own role", () => {
    const collaborators: CollaboratorGrant[] = [{ userId: "bob", role: "viewer" }];
    expect(designRoleFor("bob", privateDesign, collaborators)).toBe("viewer");

    const asEditor: CollaboratorGrant[] = [{ userId: "bob", role: "editor" }];
    expect(designRoleFor("bob", privateDesign, asEditor)).toBe("editor");
  });

  it("has no access to a private design without an invitation", () => {
    expect(designRoleFor("bob", privateDesign, [])).toBeNull();
    expect(designRoleFor(null, privateDesign, [])).toBeNull();
  });

  it("falls back to the public ceiling for an uninvited caller", () => {
    expect(designRoleFor("bob", publicViewerDesign, [])).toBe("viewer");
    expect(designRoleFor("bob", publicEditorDesign, [])).toBe("editor");
  });

  it("grants the public ceiling even to a caller with no account", () => {
    expect(designRoleFor(null, publicViewerDesign, [])).toBe("viewer");
  });

  it("prefers an explicit invitation over the public ceiling", () => {
    const collaborators: CollaboratorGrant[] = [{ userId: "bob", role: "editor" }];
    // Bob's own grant is "editor", stronger than the link's "viewer" ceiling.
    expect(designRoleFor("bob", publicViewerDesign, collaborators)).toBe("editor");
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
    expect(designRoleFor("bob", misconfigured, [])).toBeNull();
  });
});
