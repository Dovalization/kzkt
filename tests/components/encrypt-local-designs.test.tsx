import "fake-indexeddb/auto";

import IdbBackend from "@isomorphic-git/lightning-fs/src/IdbBackend.js";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EncryptLocalDesigns } from "@/components/workspace/encrypt-local-designs";
import { readEncryptionState } from "@/workspace/storage/encryption-migration";
import { getWorkspaceDatabaseName, getWorkspaceFilesystem } from "@/workspace/storage/filesystem";

const saveAsFile = vi.hoisted(() => vi.fn());
vi.mock("@/components/designs/save-as-file", () => ({ saveAsFile }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/designs",
  useSearchParams: () => new URLSearchParams(),
}));

const storeOf = (workspaceId: string) => ({ workspaceId, addressSegment: "ada" });

/** One file whose content is still plain, as a store from before ADR-047 keeps it. */
const createPlainFile = async (workspaceId: string) => {
  const fs = getWorkspaceFilesystem(workspaceId).promises;
  await fs.writeFile("/note.txt", "kept before", "utf8");
  const { ino } = await fs.stat("/note.txt");
  const storeName = getWorkspaceDatabaseName(workspaceId);
  await new IdbBackend(storeName, `${storeName}_files`).writeFile(
    Number(ino),
    new TextEncoder().encode("kept before"),
  );
};

beforeEach(() => {
  saveAsFile.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the encryption of local designs kept before ADR-047", () => {
  it("downloads a copy first, and only then encrypts", async () => {
    await createPlainFile("offered");
    render(<EncryptLocalDesigns store={storeOf("offered")} />);

    const button = await screen.findByRole("button", { name: "Download a backup and encrypt" });
    expect(await readEncryptionState("offered")).toEqual({ kind: "plain-files", count: 1 });

    await userEvent.click(button);
    await waitFor(() => {
      expect(screen.queryByRole("region")).toBeNull();
    });
    expect(saveAsFile).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      expect.stringMatching(/^kzkt-local-designs-\d{4}-\d{2}-\d{2}\.tar$/),
    );
    expect(await readEncryptionState("offered")).toEqual({ kind: "sealed" });
  });

  it("does not encrypt when the copy fails", async () => {
    await createPlainFile("copy-fails");
    saveAsFile.mockImplementation(() => {
      throw new Error("The download was blocked.");
    });
    render(<EncryptLocalDesigns store={storeOf("copy-fails")} />);

    await userEvent.click(
      await screen.findByRole("button", { name: "Download a backup and encrypt" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not encrypt your local designs");
    expect(alert).toHaveTextContent("The download was blocked.");
    expect(await readEncryptionState("copy-fails")).toEqual({ kind: "plain-files", count: 1 });

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("button", { name: "Download a backup and encrypt" }),
    ).toBeEnabled();
  });

  it("seals a store with nothing to encrypt, and shows nothing", async () => {
    await getWorkspaceFilesystem("nothing-plain").promises.writeFile("/note.txt", "new", "utf8");
    const { container } = render(<EncryptLocalDesigns store={storeOf("nothing-plain")} />);

    await waitFor(async () => {
      expect(await readEncryptionState("nothing-plain")).toEqual({ kind: "sealed" });
    });
    expect(container).toBeEmptyDOMElement();
    expect(saveAsFile).not.toHaveBeenCalled();
  });
});
